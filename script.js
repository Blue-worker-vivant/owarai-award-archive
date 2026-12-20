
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

    return [date, record.time || ""]
      .filter(Boolean)
      .join(" ");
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

        </div>

        <div class="detail-bottom">

          <span class="judge-summary">
            審査員：
            ${(record.judges || []).filter(j => j && j.trim()).length}名登録
          </span>

          <button
            class="primary-button"
            type="button"
            data-action="add-performance"
          >
            ＋ コンビデータを追加
          </button>

        </div>

      </div>
    `;

    content.classList.remove("hidden");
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
    const previous = [
      ...$("judgesList").querySelectorAll("input")
    ].map(i => i.value);

    const names = values.length ? values : previous;

    const safeCount = Math.max(
      0,
      Math.min(30, Number(count) || 0)
    );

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
    $("timeInput").value = record.time || "";

    $("ratingKantoInput").value = record.ratingKanto ?? "";
    $("ratingKansaiInput").value = record.ratingKansai ?? "";

    $("entryCountInput").value = record.entryCount ?? "";

    $("hostsList").innerHTML = "";

    (record.hosts?.length ? record.hosts : [""])
      .forEach(addHostRow);

    $("judgeCountInput").value = (record.judges || []).length;

    renderJudgeInputs(
      (record.judges || []).length,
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

    const record = {
      id: $("editingYearId").value || uid(),

      competition: currentCompetition,

      year,

      station: $("stationInput").value.trim(),

      date: $("dateInput").value,
      time: $("timeInput").value,

      ratingKanto: $("ratingKantoInput").value,
      ratingKansai: $("ratingKansaiInput").value,

      entryCount: $("entryCountInput").value,

      hosts: collectHosts(),

      judges: collectJudges(),

      logoData: currentLogoData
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
    const year = currentYearRecords.find(
      r => r.id === yearId
    );

    if (!year) return;

    $("performanceForm").reset();

    $("performanceYearId").value = yearId;

    $("editingPerformanceId").value = "";

    $("performanceDialogTitle").textContent = "コンビデータを追加";

    renderPerformanceScores(
      year.judges || [],
      {}
    );

    openDialog("performanceDialog");
  }

  // コンビデータ編集

  async function openEditPerformance(yearId, performance) {
    const year = currentYearRecords.find(
      r => r.id === yearId
    );

    $("performanceForm").reset();

    $("performanceYearId").value = yearId;

    $("editingPerformanceId").value = performance.id;

    $("performanceDialogTitle").textContent = "コンビデータを編集";

    $("stageInput").value = performance.stage || "1st Round";

    $("teamNameInput").value = performance.teamName || "";

    $("repechageInput").checked = !!performance.repechage;

    $("orderInput").value = performance.order ?? "";

    $("formationYearInput").value =
      performance.formationYear ?? "";

    $("routineInput").value = performance.routine || "";

    renderPerformanceScores(
      year?.judges || [],
      performance.scores || {}
    );

    openDialog("performanceDialog");
  }

  // 審査員別の点数入力

  function renderPerformanceScores(judges, scores) {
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

    updateScoreTotal();
  }

  // 合計点数の自動計算

  function updateScoreTotal() {
    const inputs = [
      ...$("performanceScores").querySelectorAll("input")
    ];

    const total = inputs.reduce((sum, input) => {
      return sum + (
        input.value === ""
          ? 0
          : Number(input.value)
      );
    }, 0);

    $("scoreTotal").textContent = `${total}点`;
  }

  // コンビデータ保存

  async function handlePerformanceSubmit(event) {
    event.preventDefault();

    const yearId = $("performanceYearId").value;

    const year = currentYearRecords.find(
      r => r.id === yearId
    );

    const scores = {};

    let invalid = false;

    $("performanceScores")
      .querySelectorAll("input")
      .forEach(input => {

        if (input.value === "") return;

        const n = Number(input.value);

        if (
          !Number.isInteger(n) ||
          n < 0 ||
          n > 100
        ) {
          invalid = true;
        }

        scores[input.dataset.judgeName] = n;
      });

    if (invalid) {
      showToast("点数は0〜100の整数で入力してください");
      return;
    }

    const formationYear = $("formationYearInput").value;

    const record = {
      id: $("editingPerformanceId").value || uid(),

      yearId,

      stage: $("stageInput").value,

      teamName: $("teamNameInput").value.trim(),

      repechage: $("repechageInput").checked,

      order: $("orderInput").value,

      formationYear: formationYear === ""
        ? ""
        : Number(formationYear),

      yearsSinceFormation: formationYear === ""
        ? null
        : Number(year.year) - Number(formationYear),

      scores,

      totalScore: Object.values(scores).reduce(
        (sum, n) => sum + Number(n),
        0
      ),

      routine: $("routineInput").value.trim()
    };

    if (
      record.formationYear &&
      record.yearsSinceFormation < 0
    ) {
      showToast("結成年は開催年より後にできません");
      return;
    }

    await savePerformance(record);

    closeDialog("performanceDialog");

    const card = [
      ...document.querySelectorAll(".year-card")
    ].find(el => el.dataset.yearId === yearId);

    if (card) {
      const updated = await getPerformances(yearId);

      renderPerformanceManager(card, updated);
    }

    showToast("コンビデータを保存しました");
  }

  // 登録済みコンビデータの表示・管理

  function renderPerformanceManager(card, records) {
    let manager = card.querySelector(".performance-manager");

    if (!manager) {
      manager = document.createElement("div");

      manager.className = "performance-manager";

      manager.style.cssText =
        "grid-column:1/-1;border-top:1px solid var(--line);padding-top:16px";

      card.querySelector(".year-details").appendChild(manager);
    }

    manager.innerHTML = `
      <div class="section-label">
        登録済みコンビデータ（${records.length}件）
      </div>

      ${
        records.length
          ? records.map(p => `
              <div
                class="performance-item"
                data-performance-id="${esc(p.id)}"
                style="
                  display:flex;
                  justify-content:space-between;
                  gap:12px;
                  align-items:center;
                  padding:10px 0;
                  border-bottom:1px solid var(--line)
                "
              >

                <div>
                  <strong>
                    ${esc(p.teamName)}
                    ${p.repechage ? "（敗者復活組）" : ""}
                  </strong>

                  <div class="hint">
                    ${esc(p.stage)}
                    ／ 合計 ${p.totalScore}点
                    ／ ${p.routine ? esc(p.routine) : "ネタ未登録"}
                  </div>
                </div>

                <div style="display:flex;gap:6px;flex-shrink:0">

                  <button
                    class="small-button"
                    data-performance-action="edit"
                  >
                    編集
                  </button>

                  <button
                    class="small-button danger"
                    data-performance-action="delete"
                  >
                    削除
                  </button>

                </div>

              </div>
            `).join("")
          : `<p class="hint">コンビデータはまだありません。</p>`
      }
    `;

    manager.querySelectorAll("[data-performance-action]")
      .forEach(button => {

        button.addEventListener("click", async () => {

          const item = button.closest(".performance-item");

          const performance = records.find(
            p => p.id === item.dataset.performanceId
          );

          if (button.dataset.performanceAction === "edit") {

            await openEditPerformance(
              card.dataset.yearId,
              performance
            );

          } else if (
            confirm(`${performance.teamName}のデータを削除しますか？`)
          ) {

            await deletePerformance(performance.id);

            const updated = await getPerformances(
              card.dataset.yearId
            );

            renderPerformanceManager(card, updated);

            showToast("コンビデータを削除しました");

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

  // コンビ追加時の一覧管理

  $("yearList").addEventListener("click", async event => {

    const button = event.target.closest(
      '[data-action="add-performance"]'
    );

    if (!button) return;

    const card = button.closest(".year-card");

    const yearId = card.dataset.yearId;

    const records = await getPerformances(yearId);

    renderPerformanceManager(card, records);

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

  // 司会追加

  $("addHostButton").addEventListener("click", () => {
    addHostRow();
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
