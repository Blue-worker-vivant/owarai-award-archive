
(() => {
  "use strict";

  const DB_NAME = "OwaraiAwardArchiveDB";
  const DB_VERSION = 1;

  const COMPETITIONS = [
    "M-1グランプリ",
    "キングオブコント",
    "R-1グランプリ",
    "THE SECOND",
    "ダブルインパクト",
    "ABCお笑いグランプリ"
  ];

  let db;
  let currentCompetition = null;
  let currentLogoData = null;
  let currentYearRecords = [];
  let toastTimer;

  const $ = id => document.getElementById(id);

  const requestToPromise = request => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  const transactionDone = tx => new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

  // データベース初期化

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;

        if (!database.objectStoreNames.contains("years")) {
          const store = database.createObjectStore("years", {
            keyPath: "id"
          });

          store.createIndex("competition", "competition", {
            unique: false
          });

          store.createIndex("competitionYear", ["competition", "year"], {
            unique: true
          });
        }

        if (!database.objectStoreNames.contains("performances")) {
          const store = database.createObjectStore("performances", {
            keyPath: "id"
          });

          store.createIndex("yearId", "yearId", {
            unique: false
          });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function uid() {
    return crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[c]);
  }

  function showToast(message) {
    $("toast").textContent = message;
    $("toast").classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
      $("toast").classList.remove("show");
    }, 2300);
  }

  function openDialog(id) {
    $(id).showModal();
  }

  function closeDialog(id) {
    $(id).close();
  }

  // データ取得・保存

  async function getYearsForCompetition(competition) {
    const tx = db.transaction("years", "readonly");

    const index = tx.objectStore("years").index("competition");

    const records = await requestToPromise(
      index.getAll(competition)
    );

    return records.sort((a, b) => Number(b.year) - Number(a.year));
  }

  async function saveYear(record) {
    const tx = db.transaction("years", "readwrite");

    tx.objectStore("years").put(record);

    await transactionDone(tx);
  }

  async function deleteYear(id) {
    const tx = db.transaction(
      ["years", "performances"],
      "readwrite"
    );

    tx.objectStore("years").delete(id);

    const index = tx.objectStore("performances").index("yearId");

    const keys = await requestToPromise(index.getAllKeys(id));

    keys.forEach(key => {
      tx.objectStore("performances").delete(key);
    });

    await transactionDone(tx);
  }

  async function getPerformances(yearId) {
    const tx = db.transaction("performances", "readonly");

    return requestToPromise(
      tx.objectStore("performances")
        .index("yearId")
        .getAll(yearId)
    );
  }

  async function savePerformance(record) {
    const tx = db.transaction("performances", "readwrite");

    tx.objectStore("performances").put(record);

    await transactionDone(tx);
  }

  async function deletePerformance(id) {
    const tx = db.transaction("performances", "readwrite");

    tx.objectStore("performances").delete(id);

    await transactionDone(tx);
  }

  // ホーム画面

  function showHome() {
    currentCompetition = null;

    $("homeView").classList.remove("hidden");
    $("competitionView").classList.add("hidden");

    $("competitionList").innerHTML = COMPETITIONS.map(name => `
      <button
        class="competition-button"
        type="button"
        data-competition="${esc(name)}"
      >
        <span>${esc(name)}</span>
        <span class="arrow">→</span>
      </button>
    `).join("");
  }

  // 大会ページ

  async function showCompetition(name) {
    currentCompetition = name;

    $("homeView").classList.add("hidden");
    $("competitionView").classList.remove("hidden");

    $("competitionTitle").textContent = name;

    await renderYears();

    window.scrollTo({
      top: 0,
      behavior: "smooth"
    });
  }

  // 年度一覧

  async function renderYears() {
    currentYearRecords = await getYearsForCompetition(
      currentCompetition
    );

    $("emptyYears").classList.toggle(
      "hidden",
      currentYearRecords.length !== 0
    );

    $("yearList").innerHTML = currentYearRecords.map(record => `
      <article class="year-card" data-year-id="${esc(record.id)}">

        <div class="year-bar">

          <button
            class="year-toggle"
            type="button"
            data-action="toggle-year"
          >
            ${esc(currentCompetition)}${esc(record.year)}
          </button>

          <div class="year-actions">

            <button
              class="small-button"
              type="button"
              data-action="edit-year"
            >
              編集
            </button>

            <button
              class="small-button danger"
              type="button"
              data-action="delete-year"
            >
              削除
            </button>

          </div>

        </div>

        <div class="year-content hidden"></div>

      </article>
    `).join("");
  }

function formatDateTime(record) {
  const date = record.date
    ? record.date.replaceAll("-", "/")
    : "";

  const start = record.startTime || record.time || "";
  const end = record.endTime || "";

  const time = start && end
    ? `${start}〜${end}`
    : start || end;

  return [date, time].filter(Boolean).join(" ");
}

  function detailLine(label, value) {
    return `
      <div class="detail-line">
        <strong>${label}：</strong>${value || "未登録"}
      </div>
    `;
  }

  // 年度の開閉

  async function toggleYear(card) {
    const content = card.querySelector(".year-content");

    if (!content.classList.contains("hidden")) {
      content.classList.add("hidden");
      content.innerHTML = "";
      return;
    }

    document.querySelectorAll(".year-content").forEach(el => {
      el.classList.add("hidden");
      el.innerHTML = "";
    });

    const record = currentYearRecords.find(
      r => r.id === card.dataset.yearId
    );

    if (!record) return;

    const logo = record.logoData
      ? `<img src="${record.logoData}" alt="大会ロゴ">`
      : "NO IMAGE";

    const hosts = (record.hosts || [])
      .filter(Boolean)
      .map(esc)
      .join("、") || "未登録";

    const kanto =
      record.ratingKanto !== "" && record.ratingKanto != null
        ? `${esc(record.ratingKanto)}％`
        : "未登録";

    const kansai =
      record.ratingKansai !== "" && record.ratingKansai != null
        ? `${esc(record.ratingKansai)}％`
        : "未登録";

    const entry =
      record.entryCount !== "" && record.entryCount != null
        ? `${Number(record.entryCount).toLocaleString("ja-JP")}組`
        : "未登録";

    content.innerHTML = `
      <div class="year-details">

        <div class="logo-display">
          ${logo}
        </div>

        <div class="detail-lines">

          ${detailLine("放送局", esc(record.station || "未登録"))}

          ${detailLine(
            "放送日時",
            esc(formatDateTime(record) || "未登録")
          )}

          ${detailLine("視聴率（関東）", kanto)}

          ${detailLine("視聴率（関西）", kansai)}

          ${detailLine("司会", hosts)}

          ${detailLine("総エントリー数", entry)}

${detailLine("決勝進出組数", record.finalistCount ? `${record.finalistCount}組` : "未登録")}

${detailLine("最終決戦進出人数", record.finalCount ? `${record.finalCount}組` : "未登録")}

        </div>

<div class="detail-bottom">

  <button
    class="primary-button"
    type="button"
    data-action="add-performance"
  >
    ＋ コンビデータを追加
  </button>

</div>

<div class="judge-seats-display ${
  isSpecial2001(record.year) ? "special-2001-judge-seats" : ""
}">
  ${
    isSpecial2001(record.year)
      ? `
        <div class="judge-group special-judge-group">
          <div class="judge-group-title">
            特別審査員
          </div>

          <div class="judge-group-seats">
            ${(record.judges || []).map(name => `
              <div class="judge-seat">
                <strong>${esc(name)}</strong>
              </div>
            `).join("")}
          </div>
        </div>

        <div class="judge-group general-judge-group">
          <div class="judge-group-title">
            一般審査員
          </div>

          <div class="judge-group-seats">
            ${GENERAL_JUDGES_2001.map(name => `
              <div class="judge-seat">
                <strong>${esc(name)}</strong>
              </div>
            `).join("")}
          </div>
        </div>
      `
      : (record.judges || []).map(name => `
          <div class="judge-seat">
            ${
              (() => {
                const match = (name || "").match(/^(.+?)[（(](.+?)[）)]$/);

                return match
                  ? `<strong>${esc(match[1])}</strong>
                     <small>（${esc(match[2])}）</small>`
                  : `<strong>${esc(name || "")}</strong>`;
              })()
            }
          </div>
        `).join("")
  }
</div>

<div class="performance-manager"></div>

        </div>

      </div>
    `;

    content.classList.remove("hidden");

const performances = await getPerformances(record.id);
await renderPerformanceManager(card, performances);

  }

  // 司会入力欄

  function addHostRow(value = "") {
    const row = document.createElement("div");

    row.className = "dynamic-row";

    row.innerHTML = `
      <input
        type="text"
        aria-label="司会者名"
        placeholder="司会者名"
        value="${esc(value)}"
      >

      <button
        type="button"
        class="remove-row"
        aria-label="この司会欄を削除"
      >
        ×
      </button>
    `;

    row.querySelector("button").addEventListener("click", () => {
      row.remove();
    });

    $("hostsList").appendChild(row);
  }

// 審査員入力欄
function renderJudgeInputs(count, values = []) {
  const year = Number($("yearInput").value);
  const is2001 = isSpecial2001(year);

  const previous = [
    ...$("judgesList").querySelectorAll("input")
  ].map(i => i.value);

  const names = values.length ? values : previous;

  const safeCount = is2001
    ? 7
    : Math.max(
        0,
        Math.min(30, Number(count) || 0)
      );

  if (is2001) {
    $("judgeCountInput").value = 7;
    $("judgeCountInput").readOnly = true;
  } else {
    $("judgeCountInput").readOnly = false;
  }

  $("judgesList").innerHTML = Array.from(
    { length: safeCount },
    (_, i) => `
      <div class="judge-item">
        <label>審査員席 ${i + 1}</label>

        <input
          type="text"
          data-judge-index="${i}"
          placeholder="審査員名"
          value="${esc(names[i] || "")}"
          ${is2001 ? "required" : ""}
        >
      </div>
    `
  ).join("");
}

  function collectHosts() {
    return [
      ...$("hostsList").querySelectorAll("input")
    ]
      .map(i => i.value.trim())
      .filter(Boolean);
  }

  function collectJudges() {
    return [
      ...$("judgesList").querySelectorAll("input")
    ].map(i => i.value.trim());
  }

  // 年度追加フォーム

  function resetYearForm() {
    $("yearForm").reset();

    $("editingYearId").value = "";

    $("yearDialogTitle").textContent = "大会データを追加";

    $("hostsList").innerHTML = "";
    $("judgesList").innerHTML = "";

    $("judgeCountInput").value = 0;

    currentLogoData = null;

    renderLogoPreview();

    addHostRow();
  }

  function renderLogoPreview() {
    $("logoPreview").innerHTML = currentLogoData
      ? `<img src="${currentLogoData}" alt="ロゴプレビュー">`
      : "NO IMAGE";
  }

// 2001年大会の特別仕様判定
function isSpecial2001(year) {
  return (
    currentCompetition === "M-1グランプリ" &&
    Number(year) === 2001
  );
}

// 一般審査員の固定名
const GENERAL_JUDGES_2001 = [
  "札幌",
  "大阪",
  "福岡"
];

function isValidCompetitionYear(year) {
  if (currentCompetition !== "M-1グランプリ") {
    return true;
  }

  return (
    (year >= 2001 && year <= 2010) ||
    year >= 2015
  );
}

  function openAddYear() {
    resetYearForm();
    openDialog("yearDialog");
  }

  // 年度編集フォーム

  function openEditYear(record) {
    resetYearForm();

    $("yearDialogTitle").textContent = "大会データを編集";

    $("editingYearId").value = record.id;

    $("yearInput").value = record.year;
    $("stationInput").value = record.station || "";

$("dateInput").value = record.date || "";
$("startTimeInput").value = record.startTime || record.time || "";
$("endTimeInput").value = record.endTime || "";

    $("ratingKantoInput").value = record.ratingKanto ?? "";
    $("ratingKansaiInput").value = record.ratingKansai ?? "";

$("finalistCountInput").value = record.finalistCount ?? "";
$("finalCountInput").value = record.finalCount ?? "";

    $("entryCountInput").value = record.entryCount ?? "";

    $("hostsList").innerHTML = "";

    (record.hosts?.length ? record.hosts : [""])
      .forEach(addHostRow);

const judgeCount = isSpecial2001(record.year)
  ? 7
  : (record.judges || []).length;

$("judgeCountInput").value = judgeCount;

renderJudgeInputs(
  judgeCount,
  record.judges || []
);

    currentLogoData = record.logoData || null;

    renderLogoPreview();

    openDialog("yearDialog");
  }

  // 年度保存

  async function handleYearSubmit(event) {
    event.preventDefault();

    const year = Number($("yearInput").value);

    const finalistCount = Number($("finalistCountInput").value);
    const finalCount = Number($("finalCountInput").value);

    if (
      !Number.isInteger(finalistCount) ||
      !Number.isInteger(finalCount) ||
      finalistCount < 1 ||
      finalCount < 1 ||
      finalistCount > 100 ||
      finalCount > finalistCount
    ) {
      showToast("決勝進出組数と最終決戦進出人数を正しく入力してください");
      return;
    }

if (!Number.isInteger(year) || !isValidCompetitionYear(year)) {
  showToast(
    currentCompetition === "M-1グランプリ"
      ? "M-1の開催年は2001～2010年、または2015年以降です"
      : "正しい開催年を入力してください"
  );
  return;
}

const judges = collectJudges();

if (isSpecial2001(year)) {
  if (
    judges.length !== 7 ||
    judges.some(name => !name)
  ) {
    showToast("2001年大会は特別審査員7人全員の名前を入力してください");
    return;
  }
}

    const record = {
      id: $("editingYearId").value || uid(),

      competition: currentCompetition,

      year,

      station: $("stationInput").value.trim(),

date: $("dateInput").value,
startTime: $("startTimeInput").value,
endTime: $("endTimeInput").value,

      ratingKanto: $("ratingKantoInput").value,
      ratingKansai: $("ratingKansaiInput").value,

      entryCount: $("entryCountInput").value,

      hosts: collectHosts(),

judges: isSpecial2001(year)
  ? judges
  : collectJudges(),

      logoData: currentLogoData,

      finalistCount: Number($("finalistCountInput").value) || 0,

      finalCount: Number($("finalCountInput").value) || 0,
    };

    try {
      await saveYear(record);

      closeDialog("yearDialog");

      await renderYears();

      showToast("大会データを保存しました");

    } catch (error) {

      if (error.name === "ConstraintError") {
        showToast("同じ開催年のデータが既にあります");
      } else {
        showToast("保存できませんでした。入力内容を確認してください");
      }

    }
  }

  // コンビデータ追加
  async function openAddPerformance(yearId) {
    const year = currentYearRecords.find(r => r.id === yearId);

    if (!year) return;

    $("performanceForm").reset();
    $("performanceYearId").value = yearId;
    $("editingPerformanceId").value = "";
    $("performanceDialogTitle").textContent = "コンビデータを追加";

    $("stageInput").value = "1st Round";
    $("catchphraseInput").value = "";

renderPerformanceScores(year.judges || [], {}, {});
    updateStageFields();

    openDialog("performanceDialog");
  }

  // コンビデータ編集
  async function openEditPerformance(yearId, performance) {
    const year = currentYearRecords.find(r => r.id === yearId);

    if (!year) return;

    $("performanceForm").reset();

    $("performanceYearId").value = yearId;
    $("editingPerformanceId").value = performance.id;

    $("performanceDialogTitle").textContent = "コンビデータを編集";

    $("stageInput").value = performance.stage || "1st Round";
    $("teamNameInput").value = performance.teamName || "";
    $("repechageInput").checked = !!performance.repechage;

    $("orderInput").value = performance.order ?? "";
    $("formationYearInput").value = performance.formationYear ?? "";
    $("votesInput").value = performance.votes ?? "";

$("entryNumberInput").value = performance.entryNumber ?? "";

$("finalOrderInput").value =
  performance.order === "後攻" ? "後攻" : "先攻";

    $("catchphraseInput").value = performance.catchphrase || "";
    $("routineInput").value = performance.routine || "";

renderPerformanceScores(
  year.judges || [],
  performance.scores || {},
  performance.generalScores || {}
);

    updateStageFields(
      performance.votedJudges || []
    );

    openDialog("performanceDialog");
  }

// ステージ別の入力欄切り替え
function updateStageFields(selectedJudges = null) {
  const isFinal = $("stageInput").value === "最終決戦";

  const yearId = $("performanceYearId").value;
  const year = currentYearRecords.find(r => r.id === yearId);

  const is2001 = year && isSpecial2001(year.year);

  $("votesField").classList.toggle("hidden", !isFinal);

  $("performanceScoresBlock").classList.toggle("hidden", isFinal);

  $("finalVotesByJudgeField").classList.toggle("hidden", !isFinal);

  $("formationYearField").classList.toggle("hidden", isFinal);
  $("catchphraseField").classList.toggle("hidden", isFinal);

  $("entryNumberField").classList.toggle("hidden", isFinal);

  $("orderLabel").textContent = isFinal
    ? "出番順（最終決戦）"
    : "出番順（1st Round）";

  $("orderInput").classList.toggle(
    "hidden",
    isFinal && is2001
  );

  $("finalOrderInput").classList.toggle(
    "hidden",
    !(isFinal && is2001)
  );

  $("orderInput").required = !(isFinal && is2001);
  $("finalOrderInput").required = isFinal && is2001;

  $("votesInput").required = isFinal;

  if (isFinal && year) {
    const checked = selectedJudges !== null
      ? selectedJudges
      : [
          ...$("finalVotesByJudge").querySelectorAll(
            'input[type="checkbox"]:checked'
          )
        ].map(input => input.value);

    const votingJudges = year.judges || [];

    renderFinalVoteInputs(
      votingJudges,
      checked,
      Number($("votesInput").value) || 0
    );
  }
}

// 最終決戦の投票先チェックボックス
function renderFinalVoteInputs(judges, selectedJudges, voteCount) {
  const selected = new Set(selectedJudges);

  $("finalVotesByJudge").innerHTML = judges
    .map((name, index) => ({ name, index }))
    .filter(j => j.name)
    .map(j => `
      <label class="score-row final-vote-row">
        <span>${esc(j.name)}</span>

        <input
          type="checkbox"
          value="${esc(j.name)}"
          data-judge-index="${j.index}"
          ${selected.has(j.name) ? "checked" : ""}
        >
      </label>
    `)
    .join("");

  $("finalVotesByJudge").dataset.voteCount = voteCount;
}

// 審査員別の点数入力
function renderPerformanceScores(judges, scores, generalScores = {}) {
  const is2001 = isSpecial2001(
    Number($("performanceYearId").value
      ? currentYearRecords.find(
          r => r.id === $("performanceYearId").value
        )?.year
      : 0)
  );

  const active = judges
    .map((name, i) => ({ name, i }))
    .filter(j => j.name);

  $("performanceScores").innerHTML = active.length
    ? active.map(j => `
        <div class="score-row">
          <label>${esc(j.name)}</label>

          <input
            type="number"
            min="0"
            max="100"
            step="1"
            data-judge-name="${esc(j.name)}"
            value="${scores[j.name] ?? ""}"
            placeholder="0〜100点"
          >
        </div>
      `).join("")
    : `
        <p class="hint">
          先に大会データで審査員名を登録してください。
        </p>
      `;

  $("generalPerformanceScores").innerHTML = is2001
    ? GENERAL_JUDGES_2001.map(name => `
        <div class="score-row">
          <label>${name}</label>

          <input
            type="number"
            min="0"
            max="100"
            step="1"
            data-general-judge="${name}"
            value="${generalScores[name] ?? ""}"
            placeholder="0〜100点"
          >
        </div>
      `).join("")
    : "";

  updateScoreTotal();
}

// 合計点数の自動計算
function updateScoreTotal() {
  const specialInputs = [
    ...$("performanceScores").querySelectorAll("input")
  ];

  const generalInputs = [
    ...$("generalPerformanceScores").querySelectorAll("input")
  ];

  const specialTotal = specialInputs.reduce(
    (sum, input) => sum + (
      input.value === "" ? 0 : Number(input.value)
    ),
    0
  );

  const generalTotal = generalInputs.reduce(
    (sum, input) => sum + (
      input.value === "" ? 0 : Number(input.value)
    ),
    0
  );

  const is2001 = generalInputs.length > 0;

  if (is2001) {
    $("specialScoreTotal").textContent = `${specialTotal} / 700点`;
    $("generalScoreTotal").textContent = `${generalTotal} / 300点`;
    $("scoreTotal").textContent =
      `${specialTotal + generalTotal} / 1000点`;
  } else {
    $("scoreTotal").textContent = `${specialTotal}点`;
  }
}

// コンビデータ保存
async function handlePerformanceSubmit(event) {
  event.preventDefault();

  const yearId = $("performanceYearId").value;
  const year = currentYearRecords.find(r => r.id === yearId);

  if (!year) return;

  const editingId = $("editingPerformanceId").value;
  const stage = $("stageInput").value;
  const is2001 = isSpecial2001(year.year);
  const isFinal = stage === "最終決戦";

  const allRecords = await getPerformances(yearId);

  const sameStageRecords = allRecords.filter(p =>
    p.stage === stage && p.id !== editingId
  );

  const limit = isFinal
    ? Number(year.finalCount)
    : Number(year.finalistCount);

  if (!limit || sameStageRecords.length >= limit) {
    showToast(
      isFinal
        ? "最終決戦進出人数の上限に達しています"
        : "決勝進出組数の上限に達しています"
    );
    return;
  }

  const teamName = $("teamNameInput").value.trim();

  if (!teamName) {
    showToast("コンビ名を入力してください");
    return;
  }

  // 出番順
  let order;

  if (isFinal && is2001) {
    order = $("finalOrderInput").value;

    if (!["先攻", "後攻"].includes(order)) {
      showToast("最終決戦の出番順を選択してください");
      return;
    }
  } else {
    order = Number($("orderInput").value);

    if (!Number.isInteger(order) || order < 1) {
      showToast("出番順を正しく入力してください");
      return;
    }
  }

  // 1st Roundのエントリーナンバー
  let entryNumber = null;

  if (!isFinal) {
    const rawEntryNumber = $("entryNumberInput").value;
    const maxEntry = Number(year.entryCount);

    if (
      rawEntryNumber === "" ||
      !Number.isInteger(Number(rawEntryNumber)) ||
      Number(rawEntryNumber) < 1
    ) {
      showToast("エントリーナンバーを正しく入力してください");
      return;
    }

    entryNumber = Number(rawEntryNumber);

    if (maxEntry > 0 && entryNumber > maxEntry) {
      showToast("エントリーナンバーが大会の総エントリー数を超えています");
      return;
    }

    const duplicateEntry = allRecords.find(p =>
      p.stage === "1st Round" &&
      p.id !== editingId &&
      Number(p.entryNumber) === entryNumber
    );

    if (duplicateEntry) {
      showToast("このエントリーナンバーは既に使用されています");
      return;
    }
  } else {
    const firstRecord = allRecords.find(p =>
      p.stage === "1st Round" &&
      p.teamName.trim() === teamName
    );

    if (!firstRecord) {
      showToast("同じコンビ名の1st Roundデータが見つかりません");
      return;
    }

    entryNumber = firstRecord.entryNumber ?? null;
  }

  // 点数データ
  const scores = {};
  const generalScores = {};
  let invalid = false;

  if (!isFinal) {
    $("performanceScores").querySelectorAll("input").forEach(input => {
      if (input.value === "") return;

      const n = Number(input.value);

      if (!Number.isInteger(n) || n < 0 || n > 100) {
        invalid = true;
      }

      scores[input.dataset.judgeName] = n;
    });

    if (is2001) {
      $("generalPerformanceScores")
        .querySelectorAll("input")
        .forEach(input => {
          if (input.value === "") return;

          const n = Number(input.value);

          if (!Number.isInteger(n) || n < 0 || n > 100) {
            invalid = true;
          }

          generalScores[input.dataset.generalJudge] = n;
        });
    }
  }

  if (invalid) {
    showToast("点数は0〜100の整数で入力してください");
    return;
  }

  const specialTotalScore = Object.values(scores).reduce(
    (sum, n) => sum + Number(n),
    0
  );

  const generalTotalScore = Object.values(generalScores).reduce(
    (sum, n) => sum + Number(n),
    0
  );

  const totalScore = specialTotalScore + generalTotalScore;

  // 最終決戦の投票データ
  const votes = $("votesInput").value;
  let votedJudges = [];

  if (isFinal) {
    if (
      votes === "" ||
      !Number.isInteger(Number(votes)) ||
      Number(votes) < 0
    ) {
      showToast("最終決戦の票数を正しく入力してください");
      return;
    }

    votedJudges = [
      ...$("finalVotesByJudge").querySelectorAll(
        'input[type="checkbox"]:checked'
      )
    ].map(input => input.value);

    if (votedJudges.length !== Number(votes)) {
      showToast("チェックした審査員数と票数を一致させてください");
      return;
    }

    const otherFinalRecords = allRecords.filter(p =>
      p.stage === "最終決戦" && p.id !== editingId
    );

    const alreadyVoted = new Set(
      otherFinalRecords.flatMap(p => p.votedJudges || [])
    );

    if (votedJudges.some(name => alreadyVoted.has(name))) {
      showToast("同じ審査員を複数のコンビに割り当てることはできません");
      return;
    }

    if (is2001 && votedJudges.some(name =>
      GENERAL_JUDGES_2001.includes(name)
    )) {
      showToast("2001年の一般審査員には投票権がありません");
      return;
    }
  }

  // 結成年
  const formationYear = isFinal
    ? ""
    : $("formationYearInput").value;

  const formation = formationYear === ""
    ? ""
    : Number(formationYear);

  if (
    formation !== "" &&
    formation > Number(year.year)
  ) {
    showToast("結成年は開催年より後にできません");
    return;
  }

  // 保存データ
  const judgeCount = (year.judges || []).filter(Boolean).length;

  const averageScore = judgeCount
    ? Number((specialTotalScore / judgeCount).toFixed(10))
    : null;

  const record = {
    id: editingId || uid(),
    yearId,
    stage,
    teamName,

    repechage: $("repechageInput").checked,

    order,

    entryNumber,

    formationYear: isFinal ? "" : formation,

    yearsSinceFormation: formation === ""
      ? null
      : Number(year.year) - formation,

    scores: isFinal ? {} : scores,

    generalScores: isFinal ? {} : generalScores,

    specialTotalScore: is2001 && !isFinal
      ? specialTotalScore
      : null,

    generalTotalScore: is2001 && !isFinal
      ? generalTotalScore
      : null,

    totalScore: isFinal ? 0 : totalScore,

    judgeCount: isFinal ? 0 : judgeCount,

    averageScore: isFinal ? null : averageScore,

    averageScoreX5: averageScore === null
      ? null
      : Number((averageScore * 5).toFixed(10)),

    averageScoreX7: averageScore === null
      ? null
      : Number((averageScore * 7).toFixed(10)),

    averageScoreX9: averageScore === null
      ? null
      : Number((averageScore * 9).toFixed(10)),

    votes: isFinal ? Number(votes) : null,

    votedJudges,

    catchphrase: isFinal
      ? ""
      : $("catchphraseInput").value.trim(),

    routine: $("routineInput").value.trim()
  };

  await savePerformance(record);

  closeDialog("performanceDialog");

  const card = document.querySelector(
    `.year-card[data-year-id="${yearId}"]`
  );

  if (card) {
    const updated = await getPerformances(yearId);
    await renderPerformanceManager(card, updated);
  }

  showToast("コンビデータを保存しました");
}

  // 登録済みコンビデータの表示・管理
function getM1EditionIndex(year) {
  if (year >= 2001 && year <= 2010) {
    return year - 2001;
  }

  if (year >= 2015) {
    return 9 + (year - 2015) + 1;
  }

  return null;
}

function getTournamentIndex(year) {
  if (currentCompetition === "M-1グランプリ") {
    return getM1EditionIndex(year);
  }

  return year;
}


async function getAdvancementHistoryLabel(
  teamName,
  currentYear,
  stage = "1st Round"
) {
  const years = await getYearsForCompetition(currentCompetition);

  const appearances = [];

  const current = Number(currentYear);
  const isM1 = currentCompetition === "M-1グランプリ";

  // 過去の進出年度を取得
  for (const yearRecord of years) {
    const year = Number(yearRecord.year);

    if (year >= current) continue;

    const performances = await getPerformances(yearRecord.id);

    const appeared = performances.some(p =>
      p.stage === stage &&
      p.teamName.trim() === teamName.trim()
    );

    if (appeared) {
      appearances.push(year);
    }
  }

  // 新しい年度から順番に並べる
  appearances.sort((a, b) => b - a);

  // 初進出
  if (appearances.length === 0) {
    return "初進出";
  }

  const previousYear = appearances[0];

  // 旧M-1と新M-1を跨いでいるか
  const acrossOldNew =
    isM1 &&
    previousYear <= 2010 &&
    current >= 2015;

  // 今回と前回の間隔
  const yearGap = current - previousYear;

  const currentIndex = getTournamentIndex(current);
  const previousIndex = getTournamentIndex(previousYear);

  const editionGap = currentIndex - previousIndex;

  // =====================================
  // ① 旧M-1と新M-1を跨ぐ場合
  // =====================================

  if (acrossOldNew) {

    // 1大会連続の場合
    if (editionGap === 1) {

      let consecutive = 1;
      let checkYear = previousYear;

      // さらに過去の大会も連続しているか確認
      for (let i = 1; i < appearances.length; i++) {

        const olderYear = appearances[i];

        if (
          getTournamentIndex(checkYear) -
          getTournamentIndex(olderYear) === 1
        ) {
          consecutive++;
          checkYear = olderYear;
        } else {
          break;
        }
      }

      const editions = consecutive + 1;

      return `${editions}大会連続${appearances.length + 1}回目`;
    }

    // 大会を空けて進出した場合
    return `${editionGap}大会ぶり${appearances.length + 1}回目`;
  }

  // =====================================
  // ② 同じ時代のM-1、または他の賞レース
  // =====================================

  if (yearGap === 1) {

    let consecutive = 1;
    let checkYear = previousYear;

    // 連続している年度を数える
    // 旧M-1と新M-1を跨いで数えない
    for (let i = 1; i < appearances.length; i++) {

      const olderYear = appearances[i];

      if (checkYear - olderYear === 1) {

        // M-1の場合、旧・新の境界を越えない
        if (
          isM1 &&
          (
            (checkYear <= 2010 && olderYear >= 2015) ||
            (checkYear >= 2015 && olderYear <= 2010)
          )
        ) {
          break;
        }

        consecutive++;
        checkYear = olderYear;

      } else {
        break;
      }
    }

    const editions = consecutive + 1;

    return `${editions}年連続${appearances.length + 1}回目`;
  }

  // 連続していない場合
  return `${yearGap}年ぶり${appearances.length + 1}回目`;
}


async function renderPerformanceManager(card, records) {
  const manager = card.querySelector(".performance-manager");

  if (!manager) return;

  const yearId = card.dataset.yearId;

  const year = currentYearRecords.find(r => r.id === yearId);

  if (!year) return;

  const finalistCount = Number(year.finalistCount) || 0;

  const judges = (year.judges || []).filter(Boolean);

  const firstRound = records.filter(
    p => p.stage === "1st Round"
  );

  const finalRound = records.filter(
    p => p.stage === "最終決戦"
  );

// 平均点と各換算点を計算・保存
for (let i = 0; i < firstRound.length; i++) {
  const p = firstRound[i];

  const count = judges.length;

  const scoreForAverage = isSpecial2001(year.year)
    ? Number(p.specialTotalScore ?? 0)
    : Number(p.totalScore || 0);

  const average = count
    ? Number((scoreForAverage / count).toFixed(10))
    : null;

  const metrics = {
    judgeCount: count,
    averageScore: average,
    averageScoreX5: average === null
      ? null
      : Number((average * 5).toFixed(10)),
    averageScoreX7: average === null
      ? null
      : Number((average * 7).toFixed(10)),
    averageScoreX9: average === null
      ? null
      : Number((average * 9).toFixed(10))
  };

  if (
    p.averageScore === undefined ||
    p.averageScoreX5 === undefined ||
    p.averageScoreX7 === undefined ||
    p.averageScoreX9 === undefined ||
    p.judgeCount === undefined
  ) {
    const updated = { ...p, ...metrics };

    await savePerformance(updated);

    firstRound[i] = updated;
  }
}

  // 最終決戦データをコンビ名で紐付け
  const finalMap = new Map(
    finalRound.map(p => [p.teamName.trim(), p])
  );

  const rows = [];

  for (const p of firstRound) {
    const final = finalMap.get(p.teamName.trim());

    const history = await getAdvancementHistoryLabel(
      p.teamName,
      year.year,
      "1st Round"
    );

    const finalHistory = final
      ? await getAdvancementHistoryLabel(
          p.teamName,
          year.year,
          "最終決戦"
        )
      : "";

    rows.push({
      teamName: p.teamName,
      repechage: p.repechage,

      history,
      finalHistory,

firstOrder: p.order,

firstScore: Number(p.totalScore || 0),

specialScore: Number(
  p.specialTotalScore ??
  Object.values(p.scores || {}).reduce(
    (sum, n) => sum + Number(n || 0),
    0
  )
),

generalScore: Number(
  p.generalTotalScore ??
  Object.values(p.generalScores || {}).reduce(
    (sum, n) => sum + Number(n || 0),
    0
  )
),

finalOrder: final ? final.order : "",

votes: final ? Number(final.votes || 0) : "",

      firstRecord: p,
      finalRecord: final || null
    });
  }

  // 初期順位を計算
  // 最終決戦進出組は票数順。
  // 同票なら1st Roundの合計点順。
  const finalists = rows
    .filter(p => p.finalRecord)
    .sort((a, b) =>
      b.votes - a.votes ||
      b.firstScore - a.firstScore ||
      a.firstOrder - b.firstOrder
    );

  // 最終決戦に進出していない組は1st Roundの点数順
  const others = rows
    .filter(p => !p.finalRecord)
    .sort((a, b) =>
      b.firstScore - a.firstScore ||
      a.firstOrder - b.firstOrder
    );

  const ranked = [...finalists, ...others];


  // 初期順位を固定して保存
  // 同順位の場合は次の順位を飛ばす方式
  // 例：1位、2位、2位、4位

  const originalRanks = new Map();

  ranked.forEach((p, index) => {
    let rank = index + 1;

    if (index > 0) {
      const previous = ranked[index - 1];

      const bothFinalists =
        !!p.finalRecord && !!previous.finalRecord;

      const bothNonFinalists =
        !p.finalRecord && !previous.finalRecord;

      let isTie = false;

      if (bothFinalists) {
        // 最終決戦進出組は票数、
        // 同票なら1st Roundの合計点数で比較
        isTie =
          p.votes === previous.votes &&
          p.firstScore === previous.firstScore;

      } else if (bothNonFinalists) {
        // 最終決戦に進出していない組は
        // 1st Roundの合計点数で比較
        isTie =
          p.firstScore === previous.firstScore;
      }

      if (isTie) {
        rank = originalRanks.get(previous.firstRecord.id);
      }
    }

    originalRanks.set(p.firstRecord.id, rank);
  });


  // 並び替え状態
  let activeSortKey = null;
  let sortCycle = 0;

// 審査員席と点数
function makeScoreSeats(record) {
  if (isSpecial2001(year.year)) {
    const specialSeats = judges.map(name => {
      const score = record.scores?.[name];

      const hasScore =
        score !== undefined &&
        score !== null &&
        score !== "";

      return `
        <div class="score-seat">
          <div class="score-seat-name">
            ${esc(name)}
          </div>

          <div class="score-seat-value ${
            hasScore
              ? Number(score) >= 90
                ? "score-gold"
                : "score-silver"
              : ""
          }">
            ${hasScore ? `${esc(score)}点` : "—"}
          </div>
        </div>
      `;
    }).join("");

    const generalSeats = GENERAL_JUDGES_2001.map(name => {
      const score = record.generalScores?.[name];

      const hasScore =
        score !== undefined &&
        score !== null &&
        score !== "";

      return `
        <div class="score-seat">
          <div class="score-seat-name">
            ${name}
          </div>

          <div class="score-seat-value ${
            hasScore
              ? Number(score) >= 90
                ? "score-gold"
                : "score-silver"
              : ""
          }">
            ${hasScore ? `${esc(score)}点` : "—"}
          </div>
        </div>
      `;
    }).join("");

    const specialTotal = Number(
      record.specialTotalScore ??
      Object.values(record.scores || {}).reduce(
        (sum, n) => sum + Number(n || 0),
        0
      )
    );

    const generalTotal = Number(
      record.generalTotalScore ??
      Object.values(record.generalScores || {}).reduce(
        (sum, n) => sum + Number(n || 0),
        0
      )
    );

    return `
      <div class="score-seats special-2001-score-seats">

        <div class="score-group special-score-group">
          <div class="score-group-title">
            特別審査員
          </div>

          <div class="score-group-seats">
            ${specialSeats}
          </div>

          <div class="score-group-total">
            特別審査員合計点数
            <strong>${specialTotal} / 700点</strong>
          </div>
        </div>

        <div class="score-group general-score-group">
          <div class="score-group-title">
            一般審査員
          </div>

          <div class="score-group-seats">
            ${generalSeats}
          </div>

          <div class="score-group-total">
            一般審査員合計点数
            <strong>${generalTotal} / 300点</strong>
          </div>
        </div>

      </div>

      <div class="score-grand-total">
        合計点数
        <strong>${specialTotal + generalTotal} / 1000点</strong>
      </div>
    `;
  }

  // 通常年度
  return `
    <div
      class="score-seats"
      style="--judge-count:${Math.max(1, judges.length)}"
    >
      ${judges.map(name => {
        const score = record.scores?.[name];

        const hasScore =
          score !== undefined &&
          score !== null &&
          score !== "";

        const gold = hasScore && Number(score) >= 90;

        return `
          <div class="score-seat">
            <div class="score-seat-name">
              ${esc(name)}
            </div>

            <div class="score-seat-value ${
              hasScore
                ? gold
                  ? "score-gold"
                  : "score-silver"
                : ""
            }">
              ${hasScore ? `${esc(score)}点` : "—"}
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

  // 編集・削除ボタン
  function actionButtons(record, label) {
    return `
      <div class="detail-actions">
        <button
          class="small-button"
          data-performance-action="edit"
          data-id="${esc(record.id)}"
        >編集</button>

        <button
          class="small-button danger"
          data-performance-action="delete"
          data-id="${esc(record.id)}"
        >削除</button>
      </div>
    `;
  }

  // 1st Round詳細
  const firstDetails = [...firstRound]
    .sort((a, b) => Number(a.order) - Number(b.order))
    .map(p => {
      const rank = originalRanks.get(p.id);

      return `
        <section class="team-detail">

          <div class="team-detail-heading">
            <h3>
              ${esc(p.order)}番目：${esc(p.teamName)}
              ${p.repechage ? "（敗者復活組）" : ""}
            </h3>

            ${actionButtons(p, "1st Round")}
          </div>

          <div class="team-detail-info">
<div>
  <strong>エントリーナンバー：</strong>
  ${esc(p.entryNumber ?? "未登録")}
</div>

            <div>
              <strong>決勝進出歴：</strong>
              ${esc(
                rows.find(r => r.firstRecord.id === p.id)?.history || ""
              )}
            </div>

            <div>
              <strong>順位：</strong>
              ${rank}位
            </div>

            <div>
              <strong>キャッチコピー：</strong>
              ${esc(p.catchphrase || "未登録")}
            </div>

<div>
  <strong>合計得点：</strong>
  ${
    isSpecial2001(year.year)
      ? `${Number(p.totalScore || 0).toLocaleString("ja-JP")} / 1000点`
      : `${Number(p.totalScore || 0).toLocaleString("ja-JP")}点`
  }
</div>

${
  isSpecial2001(year.year)
    ? `
      <div>
        <strong>特別審査員合計点数：</strong>
        ${Number(p.specialTotalScore || 0)} / 700点
      </div>

      <div>
        <strong>一般審査員合計点数：</strong>
        ${Number(p.generalTotalScore || 0)} / 300点
      </div>
    `
    : ""
}

            <div>
              <strong>披露ネタ：</strong>
              ${esc(p.routine || "未登録")}
            </div>
          </div>

          ${makeScoreSeats(p)}

        </section>
      `;
    }).join("");

  // 最終決戦詳細
  const finalDetails = [...finalRound]
    .sort((a, b) => Number(a.order) - Number(b.order))
    .map(p => {
      const history = rows.find(
        r => r.finalRecord?.id === p.id
      )?.finalHistory || "";

      return `
        <section class="team-detail">

          <div class="team-detail-heading">
<h3>
  ${
    isSpecial2001(year.year)
      ? `${esc(p.order)}：${esc(p.teamName)}`
      : `${esc(p.order)}番目：${esc(p.teamName)}`
  }
</h3>

            ${actionButtons(p, "最終決戦")}
          </div>

          <div class="team-detail-info">
<div>
  <strong>エントリーナンバー：</strong>
  ${esc(p.entryNumber ?? "未登録")}
</div>

            <div>
              <strong>最終決戦進出歴：</strong>
              ${esc(history)}
            </div>

            <div>
              <strong>票数：</strong>
              ${esc(p.votes ?? 0)}票
            </div>

            <div>
              <strong>披露ネタ：</strong>
              ${esc(p.routine || "未登録")}
            </div>
          </div>

        </section>
      `;
    }).join("");

  // 最終決戦の投票対応表
  const finalVoteMap = new Map();

  finalRound.forEach(p => {
    (p.votedJudges || []).forEach(name => {
      finalVoteMap.set(name, p.teamName);
    });
  });

  const finalVoteSeats = `
    <div class="final-vote-grid"
      style="--judge-count:${Math.max(1, judges.length)}">

      ${judges.map(name => {
        const votedTeam = finalVoteMap.get(name);

        return `
          <div class="final-vote-column">

            <div class="final-vote-judge">
              ${esc(name)}
            </div>

            <div class="final-vote-team">
              ${esc(votedTeam || "未投票")}
            </div>

          </div>
        `;
      }).join("")}

    </div>
  `;

  // 順位表を描画
  function renderTable() {
    let displayRows = [...ranked];

    if (activeSortKey && sortCycle !== 0) {
const descending = sortCycle === 1
  ? [
      "firstScore",
      "specialScore",
      "generalScore",
      "votes"
    ].includes(activeSortKey)
  : ![
      "firstScore",
      "specialScore",
      "generalScore",
      "votes"
    ].includes(activeSortKey);

      displayRows.sort((a, b) => {
        const av = a[activeSortKey];
        const bv = b[activeSortKey];

        if (av === "" || av == null) return 1;
        if (bv === "" || bv == null) return -1;

let result;

if (
  activeSortKey === "finalOrder" &&
  typeof av === "string" &&
  typeof bv === "string"
) {
  const orderRank = {
    "先攻": 1,
    "後攻": 2
  };

  result = (orderRank[av] || 999) -
    (orderRank[bv] || 999);
} else {
  result = Number(av) - Number(bv);
}

        if (result === 0) {
          return originalRanks.get(a.firstRecord.id) -
            originalRanks.get(b.firstRecord.id);
        }

        return descending ? -result : result;
      });
    }

    const bodyRows = Array.from(
      { length: finalistCount },
      (_, i) => {
        const p = displayRows[i];

        if (!p) {
          return `
            <tr>
              <td class="rank-cell">${i + 1}位</td>
<td colspan="${isSpecial2001(year.year) ? 8 : 6}"></td>
            </tr>
          `;
        }

        return `
          <tr>
            <td class="rank-cell">
              ${originalRanks.get(p.firstRecord.id)}位
            </td>

            <td class="team-cell">
              <strong>
                ${esc(p.teamName)}
                ${p.repechage ? "（敗者復活組）" : ""}
              </strong>
            </td>

            <td>${esc(p.history)}</td>

            <td>${esc(p.firstOrder)}</td>

<td>
  ${p.firstScore.toLocaleString("ja-JP")}点
</td>

${
  isSpecial2001(year.year)
    ? `
      <td>
        ${p.specialScore.toLocaleString("ja-JP")}点
      </td>

      <td>
        ${p.generalScore.toLocaleString("ja-JP")}点
      </td>
    `
    : ""
}

<td>
  ${p.finalRecord ? esc(p.finalOrder) : ""}
</td>

            <td>
              ${p.finalRecord ? `${esc(p.votes)}票` : ""}
            </td>
          </tr>
        `;
      }
    ).join("");

    manager.querySelector("tbody").innerHTML = bodyRows;

    manager.querySelectorAll("[data-sort-key]").forEach(button => {
      const key = button.dataset.sortKey;

      const active = key === activeSortKey;

      button.dataset.sortState = active
        ? String(sortCycle)
        : "0";
    });
  }

  manager.innerHTML = `
    <div class="ranking-table-wrap">

      <table class="ranking-table">

<thead>
  <tr>
    <th rowspan="2">順位</th>
    <th rowspan="2">コンビ名</th>
    <th rowspan="2">決勝戦進出歴</th>

    <th colspan="${isSpecial2001(year.year) ? 4 : 2}">
      1st Round
    </th>

    <th colspan="2">最終決戦</th>
  </tr>

  <tr>
    <th>
      <button class="sort-button" data-sort-key="firstOrder">
        出番順 ↕
      </button>
    </th>

    <th>
      <button class="sort-button" data-sort-key="firstScore">
        合計点数 ↕
      </button>
    </th>

    ${
      isSpecial2001(year.year)
        ? `
          <th>
            <button class="sort-button" data-sort-key="specialScore">
              特別審査員合計点数 ↕
            </button>
          </th>

          <th>
            <button class="sort-button" data-sort-key="generalScore">
              一般審査員合計点数 ↕
            </button>
          </th>
        `
        : ""
    }

    <th>
      <button class="sort-button" data-sort-key="finalOrder">
        出番順 ↕
      </button>
    </th>

    <th>
      <button class="sort-button" data-sort-key="votes">
        票数 ↕
      </button>
    </th>
  </tr>
</thead>

        <tbody></tbody>

      </table>

    </div>

    <div class="performance-details">

      <h2 class="performance-stage-title">
        1st Round
      </h2>

      ${firstDetails || '<p class="hint">まだ登録されていません。</p>'}

      <h2 class="performance-stage-title final-stage-title">
        最終決戦
      </h2>

      ${finalDetails || '<p class="hint">まだ登録されていません。</p>'}

      <div class="final-vote-section">
        <h3>審査員の投票先</h3>
        ${finalVoteSeats}
      </div>

    </div>
  `;

  renderTable();

  // 順位表の並び替え
  manager.querySelectorAll("[data-sort-key]").forEach(button => {
    button.addEventListener("click", () => {
      const key = button.dataset.sortKey;

      if (activeSortKey === key) {
        sortCycle = (sortCycle + 1) % 3;
      } else {
        activeSortKey = key;
        sortCycle = 1;
      }

      if (sortCycle === 0) {
        activeSortKey = null;
      }

      renderTable();
    });
  });

  // 詳細部分の編集・削除
  manager.querySelectorAll("[data-performance-action]").forEach(button => {
    button.addEventListener("click", async () => {
      const id = button.dataset.id;

      const action = button.dataset.performanceAction;

      const performance = records.find(p => p.id === id);

      if (!performance) return;

      if (action === "edit") {
        await openEditPerformance(yearId, performance);
        return;
      }

      if (action === "delete") {
        if (!confirm(`${performance.teamName}のデータを削除しますか？`)) {
          return;
        }

        await deletePerformance(id);

        const updated = await getPerformances(yearId);

        await renderPerformanceManager(card, updated);

        showToast("削除しました");
      }
    });
  });
}

  // イベント設定

  $("homeButton").addEventListener("click", showHome);

  $("competitionList").addEventListener("click", event => {

    const button = event.target.closest("[data-competition]");

    if (button) {
      showCompetition(button.dataset.competition);
    }

  });

  $("addYearButton").addEventListener("click", openAddYear);

  $("yearList").addEventListener("click", async event => {

    const actionButton = event.target.closest("[data-action]");

    if (!actionButton) return;

    const card = actionButton.closest(".year-card");

    const id = card.dataset.yearId;

    const record = currentYearRecords.find(
      r => r.id === id
    );

    switch (actionButton.dataset.action) {

      case "toggle-year":
        await toggleYear(card);
        break;

      case "edit-year":
        openEditYear(record);
        break;

      case "delete-year":

        if (
          confirm(
            `${currentCompetition}${record.year}の大会データと、登録済みコンビデータを削除しますか？`
          )
        ) {

          await deleteYear(id);

          await renderYears();

          showToast("削除しました");

        }

        break;

      case "add-performance":
        await openAddPerformance(id);
        break;

    }

  });

// コンビ名入力時にエントリーナンバーを自動取得
$("teamNameInput").addEventListener("input", async () => {
  const yearId = $("performanceYearId").value;
  const year = currentYearRecords.find(r => r.id === yearId);

  if (!year) return;

  const isFinal = $("stageInput").value === "最終決戦";

  $("matchedEntryNumberField").classList.toggle(
    "hidden",
    !isFinal
  );

  if (!isFinal) return;

  const teamName = $("teamNameInput").value.trim();

  if (!teamName) {
    $("matchedEntryNumberInput").value = "";
    return;
  }

  const records = await getPerformances(yearId);

  const firstRecord = records.find(p =>
    p.stage === "1st Round" &&
    p.teamName.trim() === teamName
  );

  $("matchedEntryNumberInput").value =
    firstRecord?.entryNumber ?? "未登録";
});

  // フォーム送信

  $("yearForm").addEventListener(
    "submit",
    handleYearSubmit
  );

  $("performanceForm").addEventListener(
    "submit",
    handlePerformanceSubmit
  );

  // ステージ変更時に入力欄を切り替える
  $("stageInput").addEventListener(
    "change",
    updateStageFields
  );

$("stageInput").addEventListener("change", async () => {
  const isFinal = $("stageInput").value === "最終決戦";

  $("matchedEntryNumberField").classList.toggle(
    "hidden",
    !isFinal
  );

  if (!isFinal) {
    $("matchedEntryNumberInput").value = "";
    return;
  }

  const yearId = $("performanceYearId").value;
  const teamName = $("teamNameInput").value.trim();

  if (!yearId || !teamName) return;

  const records = await getPerformances(yearId);

  const firstRecord = records.find(p =>
    p.stage === "1st Round" &&
    p.teamName.trim() === teamName
  );

  $("matchedEntryNumberInput").value =
    firstRecord?.entryNumber ?? "未登録";
});

  // 最終決戦の投票数変更
  $("votesInput").addEventListener("input", () => {
    updateStageFields();
  });

  // 投票する審査員の人数を制限
  $("finalVotesByJudge").addEventListener("change", event => {
    const checkbox = event.target;

    if (!checkbox.matches('input[type="checkbox"]')) return;

    const checked = $("finalVotesByJudge").querySelectorAll(
      'input[type="checkbox"]:checked'
    ).length;

    const required = Number($("votesInput").value) || 0;

    if (checked > required) {
      checkbox.checked = false;
      showToast("入力した票数を超えて選択できません");
    }
  });
  
  // 司会追加

  $("addHostButton").addEventListener("click", () => {
    addHostRow();
  });

// 開催年変更時に2001年専用の審査員設定へ切り替える
$("yearInput").addEventListener("input", () => {
  const year = Number($("yearInput").value);

  if (isSpecial2001(year)) {
    renderJudgeInputs(7);
  } else {
    $("judgeCountInput").readOnly = false;
    renderJudgeInputs($("judgeCountInput").value);
  }
});

  // 審査員人数変更

  $("judgeCountInput").addEventListener("input", () => {
    renderJudgeInputs($("judgeCountInput").value);
  });

  // ロゴ画像アップロード

  $("logoInput").addEventListener("change", event => {

    const file = event.target.files?.[0];

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      showToast("画像ファイルを選択してください");
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      showToast("画像は8MB以下にしてください");
      event.target.value = "";
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      currentLogoData = reader.result;
      renderLogoPreview();
    };

    reader.readAsDataURL(file);

  });

  // ロゴ画像削除

  $("removeLogoButton").addEventListener("click", () => {

    currentLogoData = null;

    $("logoInput").value = "";

    renderLogoPreview();

  });

  // 点数変更時に合計を更新

$("performanceScores").addEventListener(
  "input",
  updateScoreTotal
);

$("generalPerformanceScores").addEventListener(
  "input",
  updateScoreTotal
);

  // ダイアログを閉じる

  document.querySelectorAll("[data-close]").forEach(button => {

    button.addEventListener("click", () => {
      closeDialog(button.dataset.close);
    });

  });

  // 起動

  async function init() {

    try {

      if (!("indexedDB" in window)) {
        throw new Error("IndexedDB unavailable");
      }

      db = await openDatabase();

      showHome();

    } catch (error) {

      $("app").innerHTML = `
        <div class="empty-state">
          このブラウザではデータベースを初期化できませんでした。
          SafariまたはChromeの通常モードで開いてください。
        </div>
      `;

      console.error(error);

    }

  }

  init();

})();
