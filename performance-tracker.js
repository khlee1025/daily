(function () {
  const storageKeyV1 = "performance-tracker.entries.v1";
  const storageKeyV2 = "performance-tracker.entries.v2";
  let entries = loadEntries();
  let editingItem = null;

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

  const quickWork = $("#quick-work");
  const tableBody = $("#entry-table");
  const periodMode = $("#period-mode");
  const periodAnchor = $("#period-anchor");
  const periodLabel = $("#period-label");
  const reportMarkdown = $("#report-markdown");
  const deleteButton = $("#delete-entry");
  const toast = $("#toast");

  fields.date.value = todayISO();
  periodAnchor.value = todayISO();
  renderItemEditor([emptyItem(new Date().toISOString())]);

  form.addEventListener("submit", saveEntry);
  $("#reset-form").addEventListener("click", resetForm);
  $("#quick-add").addEventListener("click", quickAdd);
  quickWork.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    quickAdd();
  });
  $("#add-item").addEventListener("click", () => addItemBlock(emptyItem(new Date().toISOString())));
  fields.items.addEventListener("click", handleItemAction);
  deleteButton.addEventListener("click", deleteCurrentTarget);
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
      const normalized = normalizeEntries(loadedV2);
      localStorage.setItem(storageKeyV2, JSON.stringify(normalized));
      return normalized;
    }

    const loadedV1 = readStorage(storageKeyV1);
    if (loadedV1) {
      const migrated = normalizeEntries(loadedV1);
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
    entries = normalizeEntries(entries);
    localStorage.setItem(storageKeyV2, JSON.stringify(entries));
  }

  function quickAdd() {
    const work = clean(quickWork.value);
    if (!work) {
      showToast("빠르게 남길 한 일을 입력해 주세요.");
      return;
    }

    const now = new Date().toISOString();
    appendItemsToDate(todayISO(), [normalizeItem({ work, time: now }, now)], now);
    persist();
    quickWork.value = "";
    periodAnchor.value = todayISO();
    render();
    showToast("오늘 기록에 빠르게 추가했어요.");
  }

  function saveEntry(event) {
    event.preventDefault();

    const now = new Date().toISOString();
    const date = fields.date.value;
    const items = collectItems(now);

    if (!date) {
      showToast("날짜는 꼭 필요해요.");
      return;
    }

    if (editingItem) {
      if (!items.length) {
        showToast("수정할 항목 내용이 필요해요.");
        return;
      }
      updateEditedItem(date, items[0], now);
      persist();
      resetForm();
      render();
      showToast("항목을 수정했어요.");
      return;
    }

    if (!items.length) {
      showToast("기록 항목은 하나 이상 필요해요.");
      return;
    }

    appendItemsToDate(date, items, now);
    persist();
    resetForm();
    render();
    showToast("그 날짜 기록에 항목을 덧붙였어요.");
  }

  function appendItemsToDate(date, items, now) {
    const target = findEntryByDate(date);
    if (target) {
      target.items = mergeItems([...contentItems(target), ...items], target.createdAt || now);
      updateEntryMeta(target, now, { force: false });
      return target;
    }

    const entry = {
      id: makeId("entry"),
      date,
      items: mergeItems(items, now),
      next: clean(fields.next.value),
      impact: fields.impact.value || "불확실성 해소",
      tags: splitTags(fields.tags.value),
      createdAt: now,
      updatedAt: now,
    };
    entries.push(entry);
    return entry;
  }

  function updateEditedItem(date, item, now) {
    const sourceEntry = findEntry(editingItem.entryId);
    const previousItem = sourceEntry?.items.find((candidate) => candidate.id === editingItem.itemId);
    const updatedItem = normalizeItem(
      {
        ...item,
        id: editingItem.itemId,
        time: previousItem?.time || item.time || now,
      },
      now
    );

    if (sourceEntry && sourceEntry.date === date) {
      sourceEntry.items = contentItems(sourceEntry).map((candidate) =>
        candidate.id === editingItem.itemId ? updatedItem : candidate
      );
      updateEntryMeta(sourceEntry, now, { force: true });
      return;
    }

    if (sourceEntry) {
      sourceEntry.items = contentItems(sourceEntry).filter((candidate) => candidate.id !== editingItem.itemId);
      sourceEntry.updatedAt = now;
    }

    const targetEntry = findEntryByDate(date);
    if (targetEntry) {
      targetEntry.items = mergeItems([...contentItems(targetEntry), updatedItem], targetEntry.createdAt || now);
      updateEntryMeta(targetEntry, now, { force: true });
    } else {
      entries.push({
        id: makeId("entry"),
        date,
        items: [updatedItem],
        next: clean(fields.next.value),
        impact: fields.impact.value || "불확실성 해소",
        tags: splitTags(fields.tags.value),
        createdAt: now,
        updatedAt: now,
      });
    }

    entries = entries.filter((entry) => contentItems(entry).length);
  }

  function updateEntryMeta(entry, now, options = {}) {
    const force = Boolean(options.force);
    const next = clean(fields.next.value);
    const tags = splitTags(fields.tags.value);

    entry.next = force ? next : next || entry.next || "";
    entry.impact = force ? fields.impact.value : impactForAppend(entry);
    entry.tags = force ? tags : tags.length ? tags : entry.tags || [];
    entry.updatedAt = now;
  }

  function impactForAppend(entry) {
    if (!entry.impact) return fields.impact.value || "불확실성 해소";
    if (fields.impact.value && fields.impact.value !== "불확실성 해소") return fields.impact.value;
    return entry.impact;
  }

  function deleteCurrentTarget() {
    if (editingItem) {
      deleteCurrentItem();
      return;
    }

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

  function deleteCurrentItem() {
    const entry = findEntry(editingItem.entryId);
    if (!entry) return;

    entry.items = contentItems(entry).filter((candidate) => candidate.id !== editingItem.itemId);
    entry.updatedAt = new Date().toISOString();
    entries = entries.filter((candidate) => contentItems(candidate).length);
    persist();
    resetForm();
    render();
    showToast("항목을 삭제했어요.");
  }

  function resetForm() {
    form.reset();
    editingItem = null;
    fields.id.value = "";
    fields.date.value = todayISO();
    fields.impact.value = "불확실성 해소";
    renderItemEditor([emptyItem(new Date().toISOString())]);
    deleteButton.hidden = true;
    deleteButton.textContent = "삭제";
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

    tableBody.querySelectorAll("[data-edit-item]").forEach((button) => {
      button.addEventListener("click", () => editItem(button.dataset.editEntry, button.dataset.editItem));
    });

    tableBody.querySelectorAll("[data-delete]").forEach((button) => {
      button.addEventListener("click", () => deleteEntry(button.dataset.delete));
    });

    if (!selected.length && orderedAll.length) {
      reportMarkdown.value = buildMarkdown(orderedAll);
    }
  }

  function renderRow(entry) {
    const items = contentItems(entry);
    return `
      <tr>
        <td class="date-cell">
          ${escapeHTML(formatDate(entry.date))}
          <span class="type-pill">${escapeHTML(entry.impact || "기록")}</span>
          ${entry.tags?.length ? `<div class="tags">${escapeHTML(entry.tags.map((tag) => `#${tag}`).join(" "))}</div>` : ""}
        </td>
        <td>${workItemList(entry, items)}</td>
        <td>${resultRiskList(items)}</td>
        <td>${itemList(items, "evidence")}</td>
        <td>${paragraph(entry.next || "")}</td>
        <td>
          <div class="row-actions">
            <button class="ghost-button" type="button" data-delete="${escapeHTML(entry.id)}">일자 삭제</button>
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

  function editItem(entryId, itemId) {
    const entry = findEntry(entryId);
    if (!entry) return;
    const item = contentItems(entry).find((candidate) => candidate.id === itemId);
    if (!item) return;

    editingItem = { entryId, itemId };
    fields.id.value = entry.id;
    fields.date.value = entry.date;
    renderItemEditor([item]);
    fields.next.value = entry.next || "";
    fields.impact.value = entry.impact || "불확실성 해소";
    fields.tags.value = (entry.tags || []).join(", ");
    deleteButton.hidden = false;
    deleteButton.textContent = "항목 삭제";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function deleteEntry(id) {
    const entry = findEntry(id);
    if (!entry) return;
    if (!window.confirm(`${formatDate(entry.date)} 기록 전체를 삭제할까요?`)) return;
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
    const itemTime = item.time ? formatTime(item.time) : "저장 시 기록";
    return `
      <section class="item-block" data-item-index="${index}" data-item-id="${escapeHTML(item.id || "")}" data-item-time="${escapeHTML(item.time || "")}">
        <div class="item-block-heading">
          <strong>항목 <span data-item-number>${index + 1}</span><span class="item-time">${escapeHTML(itemTime)}</span></strong>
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

  function addItemBlock(item = emptyItem(new Date().toISOString())) {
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

  function collectItems(now) {
    return [...fields.items.querySelectorAll(".item-block")]
      .map((block) => {
        const item = {
          id: block.dataset.itemId,
          time: block.dataset.itemTime || now,
        };
        block.querySelectorAll("[data-item-field]").forEach((input) => {
          item[input.dataset.itemField] = clean(input.value);
        });
        return normalizeItem(item, now);
      })
      .filter(hasItemContent);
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
      .sort((a, b) => itemScore(b) - itemScore(a) || String(b.item.time).localeCompare(String(a.item.time)))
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
      "| 날짜 | 항목 | 시각 | 한 일 | 결과 | 증거 |",
      "| --- | --- | --- | --- | --- | --- |",
      ...rows
        .sort((a, b) => a.entry.date.localeCompare(b.entry.date) || String(a.item.time).localeCompare(String(b.item.time)))
        .map((row) =>
          [
            formatDate(row.entry.date),
            String(row.index + 1),
            formatTime(row.item.time),
            inlineCell(row.item.work),
            inlineCell(row.item.result || row.item.work),
            inlineCell(row.item.evidence),
          ].join(" | ")
        )
        .map((line) => `| ${line} |`),
    ].join("\n");
  }

  function flattenEntries(source) {
    return [...source]
      .sort(sortByDateAsc)
      .flatMap((entry) => contentItems(entry).map((item, index) => ({ entry, item, index })));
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
    return `${formatDate(row.entry.date)} ${formatTime(row.item.time)} 항목 ${row.index + 1}${work}`;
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
      ["date", "time", "impact", "work", "result", "blocker", "evidence", "learning", "next", "tags"],
      ...getSelectedEntries()
        .sort(sortByDateAsc)
        .flatMap((entry) =>
          contentItems(entry).map((item) => [
            entry.date,
            item.time,
            entry.impact,
            item.work,
            item.result,
            item.blocker,
            item.evidence,
            item.learning,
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

        entries = mergeEntries(entries, incoming);
        persist();
        resetForm();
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
    return normalizeEntries([...current, ...incoming]);
  }

  function normalizeEntries(source) {
    const map = new Map();
    (Array.isArray(source) ? source : []).map(normalizeEntry).forEach((entry) => {
      const existing = map.get(entry.date);
      if (!existing) {
        map.set(entry.date, entry);
        return;
      }

      const newerIncoming = String(entry.updatedAt || "").localeCompare(String(existing.updatedAt || "")) > 0;
      const merged = {
        id: existing.id || entry.id || makeId("entry"),
        date: entry.date,
        items: mergeItems([...contentItems(existing), ...contentItems(entry)], existing.createdAt || entry.createdAt),
        next: newerIncoming ? entry.next || existing.next || "" : existing.next || entry.next || "",
        impact: newerIncoming ? entry.impact || existing.impact || "불확실성 해소" : existing.impact || entry.impact || "불확실성 해소",
        tags: newerIncoming ? entry.tags?.length ? entry.tags : existing.tags || [] : existing.tags?.length ? existing.tags : entry.tags || [],
        createdAt: earliestTime(existing.createdAt, entry.createdAt),
        updatedAt: latestTime(existing.updatedAt, entry.updatedAt),
      };
      map.set(entry.date, merged);
    });

    return [...map.values()]
      .map((entry) => ({ ...entry, items: mergeItems(contentItems(entry), entry.createdAt || entry.updatedAt) }))
      .filter((entry) => contentItems(entry).length)
      .sort(sortByDateAsc);
  }

  function normalizeEntry(entry) {
    const now = new Date().toISOString();
    const createdAt = normalizeTime(entry?.createdAt, entry?.updatedAt || now);
    const updatedAt = normalizeTime(entry?.updatedAt, createdAt);
    const fallbackTime = createdAt || updatedAt || now;
    const items = Array.isArray(entry?.items)
      ? normalizeStoredItems(entry.items, fallbackTime)
      : normalizeStoredItems(
          [
            {
              id: entry?.itemId,
              work: entry?.work,
              result: entry?.result || entry?.learning,
              blocker: entry?.blocker,
              evidence: entry?.evidence,
              learning: entry?.learning,
              time: entry?.time || entry?.createdAt || entry?.updatedAt,
            },
          ],
          fallbackTime
        );

    return {
      id: entry?.id || makeId("entry"),
      date: entry?.date || todayISO(),
      items,
      next: clean(entry?.next || ""),
      impact: entry?.impact || "불확실성 해소",
      tags: Array.isArray(entry?.tags) ? entry.tags.map(clean).filter(Boolean) : splitTags(entry?.tags || ""),
      createdAt,
      updatedAt,
    };
  }

  function normalizeItems(items) {
    const fallbackTime = new Date().toISOString();
    const normalized = normalizeStoredItems(items, fallbackTime);
    if (normalized.length) return normalized;
    const first = Array.isArray(items) && items[0] ? items[0] : {};
    return [emptyItem(normalizeTime(first.time, fallbackTime))];
  }

  function normalizeStoredItems(items, fallbackTime) {
    return (Array.isArray(items) ? items : [])
      .map((item) => normalizeItem(item, fallbackTime))
      .filter(hasItemContent)
      .sort(sortByTimeAsc);
  }

  function normalizeItem(item = {}, fallbackTime = new Date().toISOString()) {
    const time = normalizeTime(item.time, fallbackTime);
    return {
      id: clean(item.id || "") || makeId("item"),
      work: clean(item.work || ""),
      result: clean(item.result || ""),
      blocker: clean(item.blocker || ""),
      evidence: clean(item.evidence || ""),
      learning: clean(item.learning || ""),
      time,
    };
  }

  function emptyItem(time = "") {
    return {
      id: "",
      work: "",
      result: "",
      blocker: "",
      evidence: "",
      learning: "",
      time,
    };
  }

  function hasItemContent(item) {
    return Boolean(item.work || item.result || item.blocker || item.evidence || item.learning);
  }

  function contentItems(entry) {
    return normalizeStoredItems(entry?.items || [], entry?.createdAt || entry?.updatedAt || new Date().toISOString());
  }

  function mergeItems(items, fallbackTime) {
    const map = new Map();
    normalizeStoredItems(items, fallbackTime || new Date().toISOString()).forEach((item) => {
      map.set(item.id, item);
    });
    return [...map.values()].sort(sortByTimeAsc);
  }

  function hasEvidence(entry) {
    return contentItems(entry).some((item) => item.evidence);
  }

  function workItemList(entry, items) {
    if (!items.length) return '<span class="muted">-</span>';
    return `<ol class="cell-list">${items.map((item) => {
      const text = item.work || item.result || item.learning || item.blocker || item.evidence;
      return `
        <li>
          <button class="item-link" type="button" data-edit-entry="${escapeHTML(entry.id)}" data-edit-item="${escapeHTML(item.id)}">
            <span class="time-chip">${escapeHTML(formatTime(item.time))}</span>
            <span>${escapeHTML(text)}</span>
          </button>
        </li>
      `;
    }).join("")}</ol>`;
  }

  function itemList(items, field) {
    const values = items
      .map((item) => ({ time: item.time, value: clean(item[field]) }))
      .filter((item) => item.value);
    if (!values.length) return '<span class="muted">-</span>';
    return `<ol class="cell-list">${values.map((item) => `<li><span class="time-chip">${escapeHTML(formatTime(item.time))}</span> ${escapeHTML(item.value)}</li>`).join("")}</ol>`;
  }

  function resultRiskList(items) {
    const values = items
      .map((item) => ({ time: item.time, value: item.result || item.learning || item.blocker }))
      .filter((item) => item.value);
    if (!values.length) return '<span class="muted">-</span>';
    return `<ol class="cell-list">${values.map((item) => `<li><span class="time-chip">${escapeHTML(formatTime(item.time))}</span> ${escapeHTML(item.value)}</li>`).join("")}</ol>`;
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

  function findEntryByDate(date) {
    return entries.find((entry) => entry.date === date);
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

  function sortByTimeAsc(a, b) {
    return String(a.time || "").localeCompare(String(b.time || "")) || String(a.id || "").localeCompare(String(b.id || ""));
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

  function formatTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "--:--";
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }

  function normalizeTime(value, fallback) {
    const candidate = clean(value || fallback || new Date().toISOString());
    const date = new Date(candidate);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
    const fallbackDate = new Date(fallback || Date.now());
    return Number.isNaN(fallbackDate.getTime()) ? new Date().toISOString() : fallbackDate.toISOString();
  }

  function earliestTime(a, b) {
    const first = normalizeTime(a, b || new Date().toISOString());
    const second = normalizeTime(b, first);
    return first.localeCompare(second) <= 0 ? first : second;
  }

  function latestTime(a, b) {
    const first = normalizeTime(a, b || new Date().toISOString());
    const second = normalizeTime(b, first);
    return first.localeCompare(second) >= 0 ? first : second;
  }

  function makeId(prefix = "entry") {
    if (window.crypto?.randomUUID) return `${prefix}-${window.crypto.randomUUID()}`;
    return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  let toastTimer;
  function showToast(message) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("is-visible");
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2200);
  }
})();
