(function () {
  const storageKeyV1 = "performance-tracker.entries.v1";
  const storageKeyV2 = "performance-tracker.entries.v2";
  let entries = loadEntries();

  const $ = (selector) => document.querySelector(selector);

  const form = $("#entry-form");
  const fields = {
    id: $("#entry-id"),
    date: $("#entry-date"),
    items: $("#items-container"),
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
  renderItemEditor([emptyItem()]);

  form.addEventListener("submit", saveEntry);
  $("#reset-form").addEventListener("click", resetForm);
  $("#add-item").addEventListener("click", () => addItemBlock());
  fields.items.addEventListener("click", handleItemAction);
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
    const loadedV2 = readStorage(storageKeyV2);
    if (loadedV2) {
      const normalized = loadedV2.map(normalizeEntry).sort(sortByDateAsc);
      localStorage.setItem(storageKeyV2, JSON.stringify(normalized));
      return normalized;
    }

    const loadedV1 = readStorage(storageKeyV1);
    if (loadedV1) {
      const migrated = loadedV1.map(normalizeEntry).sort(sortByDateAsc);
      localStorage.setItem(storageKeyV2, JSON.stringify(migrated));
      return migrated;
    }

    return [];
  }

  function readStorage(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const entriesValue = Array.isArray(parsed) ? parsed : parsed.entries;
      return Array.isArray(entriesValue) ? entriesValue : null;
    } catch (error) {
      console.warn(`Failed to load ${key}`, error);
      return null;
    }
  }

  function persist() {
    localStorage.setItem(storageKeyV2, JSON.stringify(entries));
  }

  function saveEntry(event) {
    event.preventDefault();

    const now = new Date().toISOString();
    const existingId = fields.id.value;
    const items = collectItems();

    if (!fields.date.value || !items.length) {
      showToast("날짜와 기록 항목은 꼭 필요해요.");
      return;
    }

    const entry = {
      id: existingId || makeId(),
      date: fields.date.value,
      items,
      next: clean(fields.next.value),
      impact: fields.impact.value,
      tags: splitTags(fields.tags.value),
      createdAt: existingId ? findEntry(existingId)?.createdAt || now : now,
      updatedAt: now,
    };

    const index = entries.findIndex((item) => item.id === entry.id);
    if (index >= 0) {
      entries[index] = entry;
    } else {
      entries.push(entry);
    }

    entries = entries.map(normalizeEntry).sort(sortByDateAsc);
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
    renderItemEditor([emptyItem()]);
    deleteButton.hidden = true;
  }

  function render() {
    const selected = getSelectedEntries();
    const orderedAll = [...entries].sort(sortByDateDesc);

    $("#stat-total").textContent = entries.length;
    $("#stat-period").textContent = selected.length;
    $("#stat-evidence").textContent = selected.filter(hasEvidence).length;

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
    const items = normalizeItems(entry.items);
    return `
      <tr>
        <td class="date-cell">
          ${escapeHTML(formatDate(entry.date))}
          <span class="type-pill">${escapeHTML(entry.impact || "기록")}</span>
          ${entry.tags?.length ? `<div class="tags">${escapeHTML(entry.tags.map((tag) => `#${tag}`).join(" "))}</div>` : ""}
        </td>
        <td>${itemList(items, "work")}</td>
        <td>${resultRiskList(items)}</td>
        <td>${itemList(items, "evidence")}</td>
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
    renderItemEditor(normalizeItems(entry.items));
    fields.next.value = entry.next || "";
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

  function renderItemEditor(items) {
    const normalized = normalizeItems(items);
    fields.items.innerHTML = normalized.map(renderItemBlock).join("");
    updateItemNumbers();
  }

  function renderItemBlock(item, index) {
    return `
      <section class="item-block" data-item-index="${index}">
        <div class="item-block-heading">
          <strong>항목 <span data-item-number>${index + 1}</span></strong>
          <button class="ghost-button item-delete" type="button" data-remove-item>삭제</button>
        </div>
        <label class="field">
          <span>한 일</span>
          <textarea data-item-field="work" rows="3" placeholder="예: Codex 세션 경로 추적 방식 실험">${escapeHTML(item.work)}</textarea>
        </label>
        <label class="field">
          <span>그래서 바뀐 것(결과)</span>
          <textarea data-item-field="result" rows="3" placeholder="예: 병목이 세션 위치 기억이 아니라 마지막 상태 요약 부재임을 확인">${escapeHTML(item.result)}</textarea>
        </label>
        <label class="field">
          <span>막힌 문제</span>
          <textarea data-item-field="blocker" rows="2" placeholder="예: 세션별 마지막 작업 상태를 자동 추출하기 어려움">${escapeHTML(item.blocker)}</textarea>
        </label>
        <label class="field">
          <span>남길 증거</span>
          <textarea data-item-field="evidence" rows="2" placeholder="예: 테스트 로그, 폴더 구조 캡처, 실패 접근 2개">${escapeHTML(item.evidence)}</textarea>
        </label>
        <label class="field">
          <span>알아낸 것</span>
          <textarea data-item-field="learning" rows="2" placeholder="예: 경로 기억보다 상태 요약이 중요함">${escapeHTML(item.learning)}</textarea>
        </label>
      </section>
    `;
  }

  function addItemBlock(item = emptyItem()) {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = renderItemBlock(normalizeItem(item), fields.items.querySelectorAll(".item-block").length);
    fields.items.append(wrapper.firstElementChild);
    updateItemNumbers();
  }

  function handleItemAction(event) {
    const button = event.target.closest("[data-remove-item]");
    if (!button) return;
    const blocks = fields.items.querySelectorAll(".item-block");
    if (blocks.length <= 1) {
      showToast("항목은 하나 이상 필요해요.");
      return;
    }
    button.closest(".item-block").remove();
    updateItemNumbers();
  }

  function updateItemNumbers() {
    const blocks = fields.items.querySelectorAll(".item-block");
    blocks.forEach((block, index) => {
      block.dataset.itemIndex = String(index);
      block.querySelector("[data-item-number]").textContent = String(index + 1);
      const deleteButtonForItem = block.querySelector("[data-remove-item]");
      deleteButtonForItem.hidden = blocks.length <= 1;
    });
  }

  function collectItems() {
    return [...fields.items.querySelectorAll(".item-block")]
      .map((block) => {
        const item = {};
        block.querySelectorAll("[data-item-field]").forEach((input) => {
          item[input.dataset.itemField] = clean(input.value);
        });
        return normalizeItem(item);
      })
      .filter((item) => item.work || item.result || item.blocker || item.evidence || item.learning);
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
    const rows = flattenEntries(source);
    const byOldest = [...source].sort(sortByDateAsc);

    const topResults = rows
      .filter((row) => row.item.result)
      .sort((a, b) => itemScore(b) - itemScore(a) || b.entry.date.localeCompare(a.entry.date))
      .slice(0, 3)
      .map((row, index) => `${index + 1}. ${resultSentence(row.item)}`);

    const solvedRisks = rows.flatMap((row) => {
      const label = rowPrefix(row);
      const lines = [];
      if (row.item.learning) lines.push(`- ${label}: ${outcomeText(row.item.work, row.item.learning)}`);
      if (row.item.blocker) lines.push(`- ${label}: 리스크/막힘 - ${row.item.blocker}`);
      return lines;
    });

    const blockers = rows
      .filter((row) => row.item.blocker)
      .map((row) => `- ${rowPrefix(row)}: ${row.item.blocker}`);
    const decisions = byOldest
      .filter((entry) => entry.next)
      .map((entry) => `- ${formatDate(entry.date)} 결정/지원 필요: ${entry.next}`);
    const next = byOldest.filter((entry) => entry.next).map((entry) => `- ${formatDate(entry.date)}: ${entry.next}`);
    const evidence = rows
      .filter((row) => row.item.evidence)
      .map((row) => `- ${rowPrefix(row)}: ${row.item.evidence}`);

    return [
      `# 성과 보고 (${period})`,
      "",
      "## 이번 주 핵심 성과 (Top 3)",
      bulletBlock(topResults),
      "",
      "## 해결한 문제 / 확인한 리스크",
      bulletBlock(solvedRisks),
      "",
      "## 막힌 것 · 필요한 결정",
      bulletBlock([...blockers, ...decisions]),
      "",
      "## 다음에 이어갈 일",
      bulletBlock(next),
      "",
      "## 증거 모음",
      bulletBlock(evidence),
      "",
      "## 성과표",
      "| 날짜 | 항목 | 한 일 | 결과 | 증거 |",
      "| --- | --- | --- | --- | --- |",
      ...rows
        .sort((a, b) => a.entry.date.localeCompare(b.entry.date) || a.index - b.index)
        .map((row) =>
          [
            formatDate(row.entry.date),
            String(row.index + 1),
            inlineCell(row.item.work),
            inlineCell(row.item.result || row.item.learning || row.item.blocker || row.item.work),
            inlineCell(row.item.evidence),
          ].join(" | ")
        )
        .map((line) => `| ${line} |`),
    ].join("\n");
  }

  function flattenEntries(source) {
    return [...source]
      .sort(sortByDateAsc)
      .flatMap((entry) => normalizeItems(entry.items).map((item, index) => ({ entry, item, index })));
  }

  function resultSentence(item) {
    const base = item.result ? outcomeText(item.work, item.result) : item.work;
    return item.evidence ? `${base} (증거: ${item.evidence})` : base;
  }

  function outcomeText(work, result) {
    if (work && result) return `${work} → ${result}`;
    return result || work || "";
  }

  function rowPrefix(row) {
    const work = row.item.work ? ` ${row.item.work}` : "";
    return `${formatDate(row.entry.date)} 항목 ${row.index + 1}${work}`;
  }

  function itemScore(row) {
    const impactScores = {
      "문제 해결": 5,
      "결과물 제작": 4,
      "불확실성 해소": 3,
      "방향 전환": 3,
      "리스크 확인": 2,
    };
    return (impactScores[row.entry.impact] || 1)
      + (row.item.evidence ? 1 : 0)
      + (row.item.learning ? 0.5 : 0)
      + (row.item.blocker ? 0.25 : 0);
  }

  function bulletBlock(items) {
    return items.length ? items.join("\n") : "- 없음";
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
      ["date", "item_no", "impact", "work", "result", "blocker", "learning", "evidence", "next", "tags"],
      ...getSelectedEntries()
        .sort(sortByDateAsc)
        .flatMap((entry) =>
          normalizeItems(entry.items).map((item, index) => [
            entry.date,
            index + 1,
            entry.impact,
            item.work,
            item.result,
            item.blocker,
            item.learning,
            item.evidence,
            entry.next,
            (entry.tags || []).join(", "),
          ])
        ),
    ];

    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    downloadText("performance-entries.csv", `\uFEFF${csv}`, "text/csv;charset=utf-8");
  }

  function exportJSON() {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 2,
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
    return [...map.values()].map(normalizeEntry).sort(sortByDateAsc);
  }

  function normalizeEntry(entry) {
    const now = new Date().toISOString();
    const items = Array.isArray(entry.items)
      ? normalizeItems(entry.items)
      : normalizeItems([
          {
            work: entry.work,
            result: entry.result || entry.learning,
            blocker: entry.blocker,
            evidence: entry.evidence,
            learning: entry.learning,
          },
        ]);

    return {
      id: entry.id || makeId(),
      date: entry.date || todayISO(),
      items,
      next: clean(entry.next || ""),
      impact: entry.impact || "불확실성 해소",
      tags: Array.isArray(entry.tags) ? entry.tags.map(clean).filter(Boolean) : splitTags(entry.tags || ""),
      createdAt: entry.createdAt || now,
      updatedAt: entry.updatedAt || now,
    };
  }

  function normalizeItems(items) {
    const normalized = (Array.isArray(items) ? items : [])
      .map(normalizeItem)
      .filter((item) => item.work || item.result || item.blocker || item.evidence || item.learning);
    return normalized.length ? normalized : [emptyItem()];
  }

  function normalizeItem(item) {
    return {
      work: clean(item?.work || ""),
      result: clean(item?.result || ""),
      blocker: clean(item?.blocker || ""),
      evidence: clean(item?.evidence || ""),
      learning: clean(item?.learning || ""),
    };
  }

  function emptyItem() {
    return {
      work: "",
      result: "",
      blocker: "",
      evidence: "",
      learning: "",
    };
  }

  function hasEvidence(entry) {
    return normalizeItems(entry.items).some((item) => item.evidence);
  }

  function itemList(items, field) {
    const values = normalizeItems(items)
      .map((item, index) => ({ index, value: clean(item[field]) }))
      .filter((item) => item.value);
    if (!values.length) return '<span class="muted">-</span>';
    return `<ol class="cell-list">${values.map((item) => `<li>${escapeHTML(item.value)}</li>`).join("")}</ol>`;
  }

  function resultRiskList(items) {
    const values = normalizeItems(items)
      .map((item) => item.result || item.learning || item.blocker)
      .filter(Boolean);
    if (!values.length) return '<span class="muted">-</span>';
    return `<ol class="cell-list">${values.map((value) => `<li>${escapeHTML(value)}</li>`).join("")}</ol>`;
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
    return b.date.localeCompare(a.date) || String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  }

  function sortByDateAsc(a, b) {
    return a.date.localeCompare(b.date) || String(a.updatedAt || "").localeCompare(String(b.updatedAt || ""));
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

  function makeId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `entry-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  let toastTimer;
  function showToast(message) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("is-visible");
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2200);
  }
})();
