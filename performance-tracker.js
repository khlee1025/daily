(function () {
  const storageKey = "performance-tracker.entries.v1";
  let entries = loadEntries();

  const $ = (selector) => document.querySelector(selector);

  const form = $("#entry-form");
  const fields = {
    id: $("#entry-id"),
    date: $("#entry-date"),
    work: $("#entry-work"),
    blocker: $("#entry-blocker"),
    evidence: $("#entry-evidence"),
    learning: $("#entry-learning"),
    next: $("#entry-next"),
    impact: $("#entry-impact"),
    tags: $("#entry-tags"),
  };

  const tableBody = $("#entry-table");
  const periodMode = $("#period-mode");
  const periodAnchor = $("#period-anchor");
  const periodLabel = $("#period-label");
  const reportMarkdown = $("#report-markdown");
  const deleteButton = $("#delete-entry");
  const toast = $("#toast");

  fields.date.value = todayISO();
  periodAnchor.value = todayISO();

  form.addEventListener("submit", saveEntry);
  $("#reset-form").addEventListener("click", resetForm);
  deleteButton.addEventListener("click", deleteCurrentEntry);
  periodMode.addEventListener("change", render);
  periodAnchor.addEventListener("change", render);
  $("#copy-report").addEventListener("click", copyReport);
  $("#download-md").addEventListener("click", () => downloadText("performance-report.md", reportMarkdown.value, "text/markdown"));
  $("#export-csv").addEventListener("click", exportCSV);
  $("#export-json").addEventListener("click", exportJSON);
  $("#import-json").addEventListener("change", importJSON);

  render();

  function loadEntries() {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : [];
    } catch (error) {
      console.warn("Failed to load entries", error);
      return [];
    }
  }

  function persist() {
    localStorage.setItem(storageKey, JSON.stringify(entries));
  }

  function saveEntry(event) {
    event.preventDefault();

    const now = new Date().toISOString();
    const existingId = fields.id.value;
    const entry = {
      id: existingId || crypto.randomUUID(),
      date: fields.date.value,
      work: clean(fields.work.value),
      blocker: clean(fields.blocker.value),
      evidence: clean(fields.evidence.value),
      learning: clean(fields.learning.value),
      next: clean(fields.next.value),
      impact: fields.impact.value,
      tags: splitTags(fields.tags.value),
      createdAt: existingId ? findEntry(existingId)?.createdAt || now : now,
      updatedAt: now,
    };

    if (!entry.date || !entry.work) {
      showToast("날짜와 오늘 한 일은 꼭 필요해요.");
      return;
    }

    const index = entries.findIndex((item) => item.id === entry.id);
    if (index >= 0) {
      entries[index] = entry;
    } else {
      entries.push(entry);
    }

    persist();
    resetForm();
    render();
    showToast("기록을 저장했어요.");
  }

  function deleteCurrentEntry() {
    const id = fields.id.value;
    if (!id) return;
    const target = findEntry(id);
    const label = target ? formatDate(target.date) : "이 기록";
    if (!window.confirm(`${label} 기록을 삭제할까요?`)) return;
    entries = entries.filter((entry) => entry.id !== id);
    persist();
    resetForm();
    render();
    showToast("기록을 삭제했어요.");
  }

  function resetForm() {
    form.reset();
    fields.id.value = "";
    fields.date.value = todayISO();
    fields.impact.value = "불확실성 해소";
    deleteButton.hidden = true;
  }

  function render() {
    const selected = getSelectedEntries();
    const orderedAll = [...entries].sort(sortByDateDesc);

    $("#stat-total").textContent = entries.length;
    $("#stat-period").textContent = selected.length;
    $("#stat-evidence").textContent = selected.filter((entry) => entry.evidence).length;

    periodLabel.textContent = getPeriodLabel();
    tableBody.innerHTML = selected.length ? selected.map(renderRow).join("") : renderEmptyRow();
    reportMarkdown.value = buildMarkdown(selected);

    tableBody.querySelectorAll("[data-edit]").forEach((button) => {
      button.addEventListener("click", () => editEntry(button.dataset.edit));
    });

    tableBody.querySelectorAll("[data-delete]").forEach((button) => {
      button.addEventListener("click", () => deleteEntry(button.dataset.delete));
    });

    if (!selected.length && orderedAll.length) {
      reportMarkdown.value = buildMarkdown(orderedAll);
    }
  }

  function renderRow(entry) {
    return `
      <tr>
        <td class="date-cell">
          ${escapeHTML(formatDate(entry.date))}
          <span class="type-pill">${escapeHTML(entry.impact || "기록")}</span>
          ${entry.tags?.length ? `<div class="tags">${escapeHTML(entry.tags.map((tag) => `#${tag}`).join(" "))}</div>` : ""}
        </td>
        <td>${paragraph(entry.work)}</td>
        <td>${paragraph(entry.learning || entry.blocker || "")}</td>
        <td>${paragraph(entry.evidence || "")}</td>
        <td>${paragraph(entry.next || "")}</td>
        <td>
          <div class="row-actions">
            <button class="ghost-button" type="button" data-edit="${entry.id}">수정</button>
            <button class="ghost-button" type="button" data-delete="${entry.id}">삭제</button>
          </div>
        </td>
      </tr>
    `;
  }

  function renderEmptyRow() {
    return `
      <tr>
        <td class="empty-row" colspan="6">선택한 기간에 기록이 없어요.</td>
      </tr>
    `;
  }

  function editEntry(id) {
    const entry = findEntry(id);
    if (!entry) return;
    fields.id.value = entry.id;
    fields.date.value = entry.date;
    fields.work.value = entry.work;
    fields.blocker.value = entry.blocker;
    fields.evidence.value = entry.evidence;
    fields.learning.value = entry.learning;
    fields.next.value = entry.next;
    fields.impact.value = entry.impact || "불확실성 해소";
    fields.tags.value = (entry.tags || []).join(", ");
    deleteButton.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function deleteEntry(id) {
    const entry = findEntry(id);
    if (!entry) return;
    if (!window.confirm(`${formatDate(entry.date)} 기록을 삭제할까요?`)) return;
    entries = entries.filter((item) => item.id !== id);
    persist();
    render();
    showToast("기록을 삭제했어요.");
  }

  function getSelectedEntries() {
    const mode = periodMode.value;
    const sorted = [...entries].sort(sortByDateDesc);
    if (mode === "all") return sorted;

    const anchor = parseISO(periodAnchor.value || todayISO());
    const range = mode === "month" ? monthRange(anchor) : weekRange(anchor);

    return sorted.filter((entry) => {
      const date = parseISO(entry.date);
      return date >= range.start && date <= range.end;
    });
  }

  function getPeriodLabel() {
    if (periodMode.value === "all") return "전체 기록";

    const anchor = parseISO(periodAnchor.value || todayISO());
    const range = periodMode.value === "month" ? monthRange(anchor) : weekRange(anchor);
    const title = periodMode.value === "month" ? "월간" : "주간";
    return `${title}: ${formatDate(toISO(range.start))} - ${formatDate(toISO(range.end))}`;
  }

  function buildMarkdown(selectedEntries) {
    const source = selectedEntries.length ? selectedEntries : [];
    const period = getPeriodLabel();
    const byOldest = [...source].sort(sortByDateAsc);

    const achievements = byOldest.filter((entry) => entry.work).map((entry) => `- ${formatDate(entry.date)}: ${entry.work}`);
    const solved = byOldest
      .filter((entry) => entry.learning || entry.blocker)
      .map((entry) => `- ${formatDate(entry.date)}: ${entry.learning || entry.blocker}`);
    const risks = byOldest
      .filter((entry) => entry.blocker)
      .map((entry) => `- ${formatDate(entry.date)}: ${entry.blocker}`);
    const next = byOldest.filter((entry) => entry.next).map((entry) => `- ${formatDate(entry.date)}: ${entry.next}`);
    const evidence = byOldest.filter((entry) => entry.evidence).map((entry) => `- ${formatDate(entry.date)}: ${entry.evidence}`);

    return [
      `# 성과 보고 (${period})`,
      "",
      "## 이번 주 핵심 성과",
      bulletBlock(achievements),
      "",
      "## 이번 주 해결한 문제",
      bulletBlock(solved),
      "",
      "## 처음엔 안 보였지만 확인한 리스크",
      bulletBlock(risks),
      "",
      "## 다음 주에 바로 이어갈 일",
      bulletBlock(next),
      "",
      "## 도움/결정이 필요한 부분",
      "- ",
      "",
      "## 남길 증거",
      bulletBlock(evidence),
      "",
      "## 성과표",
      "| 날짜 | 성과 유형 | 한 일 | 알아낸 것 | 증거 | 다음 판단 |",
      "| --- | --- | --- | --- | --- | --- |",
      ...byOldest.map((entry) =>
        [
          formatDate(entry.date),
          entry.impact || "",
          inlineCell(entry.work),
          inlineCell(entry.learning || entry.blocker || ""),
          inlineCell(entry.evidence || ""),
          inlineCell(entry.next || ""),
        ].join(" | ")
      ).map((line) => `| ${line} |`),
    ].join("\n");
  }

  function bulletBlock(items) {
    return items.length ? items.join("\n") : "- ";
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(reportMarkdown.value);
      showToast("보고 초안을 복사했어요.");
    } catch (error) {
      reportMarkdown.select();
      document.execCommand("copy");
      showToast("선택된 보고 초안을 복사했어요.");
    }
  }

  function exportCSV() {
    const rows = [
      ["date", "impact", "work", "blocker", "learning", "evidence", "next", "tags"],
      ...getSelectedEntries()
        .sort(sortByDateAsc)
        .map((entry) => [
          entry.date,
          entry.impact,
          entry.work,
          entry.blocker,
          entry.learning,
          entry.evidence,
          entry.next,
          (entry.tags || []).join(", "),
        ]),
    ];

    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    downloadText("performance-entries.csv", `\uFEFF${csv}`, "text/csv;charset=utf-8");
  }

  function exportJSON() {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      entries,
    };
    downloadText("performance-entries.json", JSON.stringify(payload, null, 2), "application/json");
  }

  function importJSON(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const incoming = Array.isArray(parsed) ? parsed : parsed.entries;
        if (!Array.isArray(incoming)) throw new Error("Invalid JSON");

        const merged = mergeEntries(entries, incoming.map(normalizeEntry));
        entries = merged;
        persist();
        render();
        showToast("JSON 기록을 가져왔어요.");
      } catch (error) {
        showToast("가져오기 실패: JSON 형식을 확인해 주세요.");
      } finally {
        event.target.value = "";
      }
    };
    reader.readAsText(file);
  }

  function mergeEntries(current, incoming) {
    const map = new Map(current.map((entry) => [entry.id, entry]));
    incoming.forEach((entry) => {
      map.set(entry.id, entry);
    });
    return [...map.values()].sort(sortByDateAsc);
  }

  function normalizeEntry(entry) {
    const now = new Date().toISOString();
    return {
      id: entry.id || crypto.randomUUID(),
      date: entry.date || todayISO(),
      work: clean(entry.work || ""),
      blocker: clean(entry.blocker || ""),
      evidence: clean(entry.evidence || ""),
      learning: clean(entry.learning || ""),
      next: clean(entry.next || ""),
      impact: entry.impact || "불확실성 해소",
      tags: Array.isArray(entry.tags) ? entry.tags : splitTags(entry.tags || ""),
      createdAt: entry.createdAt || now,
      updatedAt: entry.updatedAt || now,
    };
  }

  function downloadText(filename, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function clean(value) {
    return String(value || "").trim();
  }

  function splitTags(value) {
    return clean(value)
      .split(",")
      .map((tag) => tag.trim().replace(/^#/, ""))
      .filter(Boolean);
  }

  function findEntry(id) {
    return entries.find((entry) => entry.id === id);
  }

  function paragraph(value) {
    const text = clean(value);
    if (!text) return '<span class="muted">-</span>';
    return escapeHTML(text).replace(/\n/g, "<br>");
  }

  function inlineCell(value) {
    return clean(value).replace(/\n/g, " ").replace(/\|/g, "/");
  }

  function csvCell(value) {
    const text = String(value || "").replace(/"/g, '""');
    return `"${text}"`;
  }

  function escapeHTML(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function sortByDateDesc(a, b) {
    return b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt);
  }

  function sortByDateAsc(a, b) {
    return a.date.localeCompare(b.date) || a.updatedAt.localeCompare(b.updatedAt);
  }

  function todayISO() {
    return toISO(new Date());
  }

  function toISO(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function parseISO(value) {
    const [year, month, day] = String(value).split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  function weekRange(anchor) {
    const start = new Date(anchor);
    const day = start.getDay();
    const offset = day === 0 ? -6 : 1 - day;
    start.setDate(start.getDate() + offset);
    start.setHours(0, 0, 0, 0);

    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }

  function monthRange(anchor) {
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }

  function formatDate(value) {
    const date = typeof value === "string" ? parseISO(value) : value;
    return new Intl.DateTimeFormat("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
    }).format(date);
  }

  let toastTimer;
  function showToast(message) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("is-visible");
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2200);
  }
})();
