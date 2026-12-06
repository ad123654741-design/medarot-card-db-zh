(function () {
  "use strict";

  const DB = window.MEDAROT_DB || { cards: [], glossary: [], legEffects: {} };
  const CARDS = DB.cards || [];
  const GLOSSARY = DB.glossary || [];
  const LEG_EFFECTS = DB.legEffects || {};

  const CARD_TYPES = [
    "領袖徽章戰士",
    "支援徽章戰士",
    "零件卡",
    "戰術卡",
    "徽章力量",
    "徽章訓練師",
    "徽章",
    "其他（陷阱・裝置）"
  ];

  const ATTR_TYPES = [
    { name: "射擊", color: "#2563eb" },
    { name: "格鬥", color: "#dc2626" },
    { name: "防禦", color: "#d97706" },
    { name: "輔助", color: "#0891b2" },
    { name: "修復", color: "#16a34a" },
    { name: "設陷", color: "#9333ea" }
  ];

  const QUICK_KEYWORDS = [
    "護衛", "狙擊", "猛攻", "補盾", "反擊", "蓄勢", "追擊",
    "設置", "復活", "束縛", "燃燒", "凍結", "感電", "死鎖"
  ];

  const STORAGE_KEY = "medarot_rb_zh_deck_v1";

  const state = {
    tab: "cards",
    q: "",
    cardTypes: new Set(),
    attrTypes: new Set(),
    keywords: new Set(),
    part: "",
    gender: "",
    leg: "",
    medachange: false,
    sort: "id-asc",
    viewMode: "grid",
    deckIds: loadDeck(),
    filteredCards: [],
    modalList: [],
    modalIndex: -1,
    glossaryQ: ""
  };

  function loadDeck() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return new Set();
      const arr = JSON.parse(raw);
      return new Set(Array.isArray(arr) ? arr.map(Number) : []);
    } catch {
      return new Set();
    }
  }

  function saveDeck() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(state.deckIds)));
    } catch {}
    updateDeckBadge();
  }

  function updateDeckBadge() {
    const el = document.getElementById("tab-deck-count");
    if (el) el.textContent = String(state.deckIds.size);
  }

  function escapeHtml(str) {
    if (str == null) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function cardImageUrl(id) {
    return `https://medarot-island.com/cards/${id}.png`;
  }

  function powerLabel(c) {
    if (c.base_power != null) return `${c.base_power}`;
    if (c.power_bonus != null) return `+${c.power_bonus}`;
    return "";
  }

  function findGlossaryForKeyword(rawKw) {
    // rawKw is text inside 【...】, e.g. "設置：6", "狙擊：僅限領袖", "護衛"
    const base = rawKw.split("：")[0].split(":")[0].trim();
    return (
      GLOSSARY.find((g) => g.term_zh === rawKw) ||
      GLOSSARY.find((g) => g.term_zh === base) ||
      GLOSSARY.find((g) => g.keyword_match && (rawKw.startsWith(g.keyword_match) || base === g.keyword_match))
    );
  }

  function formatEffectRich(text) {
    if (!text) return "";
    let html = escapeHtml(text);
    // Highlight 〔屬性〕
    html = html.replace(/〔(射擊|格鬥|防禦|輔助|修復|設陷)〕/g, (_, attr) => {
      return `<span class="attr-pill badge-${attr}">〔${attr}〕</span>`;
    });
    // Highlight 【關鍵字】
    html = html.replace(/【([^】]+)】/g, (full, inner) => {
      const g = findGlossaryForKeyword(inner);
      const title = g ? `${g.term_zh}（${g.term_jp}）：${g.desc_zh}` : inner;
      return `<span class="kw-pill" data-kw="${escapeHtml(inner)}" title="${escapeHtml(title)}">${full}</span>`;
    });
    return html;
  }

  function extractMatchedGlossary(card) {
    const found = new Map();
    const texts = [];
    if (card.effect_zh) texts.push(card.effect_zh);
    if (card.skills) card.skills.forEach((s) => s.effect_zh && texts.push(s.effect_zh));
    const joined = texts.join("\n");
    const matches = joined.match(/【([^】]+)】/g) || [];
    matches.forEach((m) => {
      const inner = m.slice(1, -1);
      const g = findGlossaryForKeyword(inner);
      if (g && !found.has(g.term_zh)) {
        found.set(g.term_zh, g);
      }
    });
    return Array.from(found.values());
  }

  function buildSearchHaystack(c) {
    if (c._haystack) return c._haystack;
    const parts = [
      String(c.id),
      c.name_zh, c.name_jp,
      c.robot_zh, c.robot_jp,
      c.model_id,
      c.card_type_zh, c.card_type_jp,
      c.leg_zh, c.leg_jp,
      (c.types_zh || []).join(" "),
      (c.types_jp || []).join(" "),
      c.effect_zh, c.effect_jp,
      c.bonus_zh, c.bonus_jp
    ];
    if (c.skills) {
      c.skills.forEach((s) => {
        parts.push(s.name_zh, s.name_jp, s.effect_zh, s.effect_jp);
      });
    }
    c._haystack = parts.filter(Boolean).join(" ").toLowerCase();
    return c._haystack;
  }

  function applyFilters() {
    const q = state.q.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    let list = CARDS.filter((c) => {
      if (state.cardTypes.size && !state.cardTypes.has(c.card_type_zh)) return false;
      if (state.attrTypes.size && !(c.types_zh || []).some((t) => state.attrTypes.has(t))) return false;
      if (state.part && c.part_type !== state.part) return false;
      if (state.gender && c.gender_type !== state.gender) return false;
      if (state.leg && c.leg_zh !== state.leg) return false;
      if (state.medachange && !c.medachange) return false;

      if (state.keywords.size) {
        const effAll = [c.effect_zh || "", ...(c.skills || []).map((s) => s.effect_zh || "")].join(" ");
        const hitKw = Array.from(state.keywords).every((kw) => effAll.includes(`【${kw}`));
        if (!hitKw) return false;
      }

      if (tokens.length) {
        const hay = buildSearchHaystack(c);
        if (!tokens.every((tk) => hay.includes(tk))) return false;
      }
      return true;
    });

    list = sortCards(list, state.sort);
    state.filteredCards = list;
    renderCardList(list, document.getElementById("cards-container"), "cards");
    const countEl = document.getElementById("result-count");
    if (countEl) countEl.textContent = String(list.length);
  }

  function sortCards(list, mode) {
    const arr = list.slice();
    switch (mode) {
      case "power-desc":
        arr.sort((a, b) => (b.base_power ?? b.power_bonus ?? -1) - (a.base_power ?? a.power_bonus ?? -1) || a.id - b.id);
        break;
      case "cost-asc":
        arr.sort((a, b) => (a.priority_cost ?? 999) - (b.priority_cost ?? 999) || a.id - b.id);
        break;
      case "cool-asc":
        arr.sort((a, b) => (a.cooling_cost ?? 999) - (b.cooling_cost ?? 999) || a.id - b.id);
        break;
      case "name-asc":
        arr.sort((a, b) => (a.name_zh || "").localeCompare(b.name_zh || "", "zh-Hant") || a.id - b.id);
        break;
      default:
        arr.sort((a, b) => a.id - b.id);
    }
    return arr;
  }

  function getPreviewText(c) {
    if (c.skills && c.skills.length) {
      return c.skills
        .map((s) => {
          const tag = s.category_zh === "行動" && s.charge ? `[行動•充填${s.charge}]` : `[${s.category_zh}]`;
          return `${tag} ${s.name_zh}：${s.effect_zh}`;
        })
        .join(" ／ ");
    }
    if (c.effect_zh) return c.effect_zh;
    if (c.tactical_supply_zh && c.tactical_supply_zh.length) {
      const label = c.card_type_zh === "戰術卡" ? "戰術費用" : "戰術庫存";
      return `${label}：${c.tactical_supply_zh.join(" / ")} ×${c.tactical_supply_count || 1}`;
    }
    return "（無額外效果文字）";
  }

  function renderCardList(list, container, context) {
    if (!container) return;
    if (!list.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div style="font-size:36px;margin-bottom:8px;">🔍</div>
          <div style="font-size:16px;font-weight:800;color:var(--ink);margin-bottom:4px;">
            ${context === "deck" ? "尚未收藏任何對戰書籤卡牌" : "找不到符合條件的卡牌"}
          </div>
          <div style="font-size:13px;">
            ${context === "deck" ? "在「全卡圖鑑」中點擊任意卡牌左上角的 ☆，即可將愛牌加入這裡隨時速查！" : "請試著清除部分篩選條件，或改用日文原名／型號搜尋。"}
          </div>
        </div>
      `;
      return;
    }

    if (state.viewMode === "table" || context === "deck-table") {
      renderTableView(list, container, context);
      return;
    }

    const html = list
      .map((c, idx) => {
        const isSaved = state.deckIds.has(c.id);
        const pwr = powerLabel(c);
        const typeBadges = (c.types_zh || [])
          .map((t) => `<span class="badge badge-${escapeHtml(t)}">${escapeHtml(t)}</span>`)
          .join("");
        const slotBadge = c.part_type
          ? `<span class="badge badge-slot">${c.part_type === "R" ? "右腕 R" : "左腕 L"}</span>`
          : "";
        const varBadge = c.alpha_or_beta
          ? `<span class="badge badge-var">${escapeHtml(c.alpha_or_beta)}版</span>`
          : "";
        const costBadge =
          c.priority_cost != null
            ? `<span class="badge badge-cost">普攻 ${c.priority_cost}</span>`
            : c.barrier_limit != null
            ? `<span class="badge badge-cost">護盾≤${c.barrier_limit}</span>`
            : "";

        return `
          <article class="card-item" data-id="${c.id}" data-idx="${idx}" data-ctx="${context}">
            <div class="card-thumb-wrap">
              ${c.medachange ? `<span class="mc-badge">徽章變形</span>` : ""}
              <img
                class="card-thumb"
                src="${cardImageUrl(c.id)}"
                alt="${escapeHtml(c.name_zh)}"
                loading="lazy"
                decoding="async"
                onerror="this.style.display='none';this.nextElementSibling.style.display='flex';"
              />
              <div class="card-thumb-fallback" style="display:none;">
                <div style="font-size:11px;font-weight:800;opacity:0.75;">#${c.id}</div>
                <div style="font-size:14px;font-weight:900;margin:4px 0;color:var(--ink);">${escapeHtml(c.name_zh)}</div>
                <div style="font-size:11px;">${escapeHtml(c.name_jp)}</div>
              </div>
            </div>
            <div class="card-body">
              <div class="card-title-row">
                <h3 class="card-name-zh">${escapeHtml(c.name_zh)}</h3>
                ${pwr ? `<span class="card-power">${escapeHtml(pwr)}</span>` : ""}
              </div>
              <div class="card-name-jp">#${String(c.id).padStart(3, "0")} • ${escapeHtml(c.name_jp)}${c.model_id ? ` • ${escapeHtml(c.model_id)}` : ""}</div>
              <div class="badge-row">
                ${typeBadges}${slotBadge}${varBadge}${costBadge}
              </div>
              <div class="card-preview-effect">${escapeHtml(getPreviewText(c))}</div>
              <div class="card-meta-foot" style="align-items:center;">
                <span>${escapeHtml(c.card_type_zh)}${c.cooling_cost != null ? ` • 冷卻 ${c.cooling_cost}` : c.gender_type ? ` • ${c.gender_type}型` : ""}</span>
                <button type="button" class="fav-btn ${isSaved ? "saved" : ""}" data-fav="${c.id}" title="${isSaved ? "從書籤移除" : "加入我的對戰書籤"}">
                  ${isSaved ? "★ 已收藏" : "☆ 書籤"}
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    container.innerHTML = `<div class="card-grid">${html}</div>`;
  }

  function renderTableView(list, container, context) {
    const rows = list
      .map((c, idx) => {
        const isSaved = state.deckIds.has(c.id);
        const typeBadges = (c.types_zh || [])
          .map((t) => `<span class="badge badge-${escapeHtml(t)}">${escapeHtml(t)}</span>`)
          .join(" ");
        const statBits = [];
        if (c.base_power != null) statBits.push(`戰力 ${c.base_power}`);
        if (c.power_bonus != null) statBits.push(`+${c.power_bonus}`);
        if (c.priority_cost != null) statBits.push(`普攻 ${c.priority_cost}`);
        if (c.cooling_cost != null) statBits.push(`冷卻 ${c.cooling_cost}`);
        if (c.barrier_limit != null) statBits.push(`護盾≤${c.barrier_limit}`);
        if (c.part_type) statBits.push(c.part_type === "R" ? "右腕R" : "左腕L");
        if (c.leg_zh) statBits.push(c.leg_zh);
        if (c.tactical_supply_zh && c.tactical_supply_zh.length) {
          const lb = c.card_type_zh === "戰術卡" ? "費用" : "庫存";
          statBits.push(`${lb}:${c.tactical_supply_zh.join("/")}(${c.tactical_supply_count || 1})`);
        }

        let effHtml = "";
        if (c.skills && c.skills.length) {
          effHtml = c.skills
            .map((s) => {
              const ch = s.charge ? `•充填${s.charge}` : "";
              return `<div style="margin-bottom:4px;"><strong>${escapeHtml(s.name_zh)}</strong> <span style="font-size:11px;color:var(--ink-muted);">[${escapeHtml(s.category_zh)}${ch}]</span>：${formatEffectRich(s.effect_zh)}</div>`;
            })
            .join("");
        } else if (c.effect_zh) {
          effHtml = formatEffectRich(c.effect_zh);
        } else {
          effHtml = `<span style="color:var(--ink-muted);">—</span>`;
        }
        if (c.bonus_zh) {
          effHtml += `<div style="margin-top:4px;font-size:12px;color:#92400e;">★ ${escapeHtml(c.bonus_name_zh || "原廠套裝加成")}：${escapeHtml(c.bonus_zh)}</div>`;
        }

        return `
          <tr data-id="${c.id}" data-idx="${idx}" data-ctx="${context}">
            <td style="white-space:nowrap;">
              <button type="button" class="btn" style="padding:3px 7px;font-size:13px;" data-fav="${c.id}">${isSaved ? "★" : "☆"}</button>
              <span style="font-weight:800;color:var(--ink-muted);margin-left:4px;">#${String(c.id).padStart(3, "0")}</span>
            </td>
            <td class="no-print">
              <img class="tbl-thumb" src="${cardImageUrl(c.id)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'" />
            </td>
            <td style="min-width:155px;">
              <div style="font-weight:900;color:var(--ink);">${escapeHtml(c.name_zh)} ${c.alpha_or_beta ? `<span class="badge badge-var">${escapeHtml(c.alpha_or_beta)}</span>` : ""}</div>
              <div style="font-size:11.5px;color:var(--ink-muted);">${escapeHtml(c.name_jp)}</div>
              ${c.model_id ? `<div style="font-size:11px;color:var(--ink-sub);">${escapeHtml(c.model_id)}</div>` : ""}
            </td>
            <td style="min-width:105px;">
              <div style="margin-bottom:4px;"><span class="badge badge-cat">${escapeHtml(c.card_type_zh)}</span></div>
              <div>${typeBadges}</div>
            </td>
            <td style="min-width:125px;font-size:12px;font-weight:700;color:var(--ink-sub);">
              ${statBits.length ? statBits.join("<br>") : "—"}
            </td>
            <td style="min-width:260px;">${effHtml}</td>
          </tr>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="card-table-wrap">
        <table class="card-table">
          <thead>
            <tr>
              <th>編號</th>
              <th class="no-print">卡圖</th>
              <th>卡名（繁中 / 日文）</th>
              <th>種類 / 屬性</th>
              <th>數值與條件</th>
              <th>技能與繁中效果</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  function renderDeckTab() {
    const deckCards = CARDS.filter((c) => state.deckIds.has(c.id));
    renderCardList(deckCards, document.getElementById("deck-container"), "deck");
  }

  function openModal(cardId, context) {
    const list = context === "deck" ? CARDS.filter((c) => state.deckIds.has(c.id)) : state.filteredCards;
    let idx = list.findIndex((c) => c.id === cardId);
    let card = idx >= 0 ? list[idx] : CARDS.find((c) => c.id === cardId);
    if (!card) return;

    state.modalList = idx >= 0 ? list : CARDS;
    state.modalIndex = idx >= 0 ? idx : CARDS.findIndex((c) => c.id === cardId);
    renderModalCard(card);
    document.getElementById("card-modal").classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function closeModal() {
    document.getElementById("card-modal").classList.remove("open");
    document.body.style.overflow = "";
  }

  function renderModalCard(c) {
    const isSaved = state.deckIds.has(c.id);
    document.getElementById("modal-breadcrumb").textContent =
      `#${String(c.id).padStart(3, "0")} • ${c.card_type_zh}${c.model_id ? ` • ${c.model_id}` : ""}`;

    const stats = [];
    if (c.base_power != null) stats.push({ l: "基礎戰力", v: String(c.base_power) });
    if (c.power_bonus != null) stats.push({ l: "戰力加成", v: `+${c.power_bonus}` });
    if (c.priority_cost != null) stats.push({ l: "普攻充填費用", v: String(c.priority_cost) });
    if (c.cooling_cost != null) stats.push({ l: "急速冷卻費用", v: String(c.cooling_cost) });
    if (c.barrier_limit != null) stats.push({ l: "護盾門檻", v: `護盾 ≤ ${c.barrier_limit}` });
    if (c.part_type) stats.push({ l: "零件部位", v: c.part_type === "R" ? "右腕 (R)" : "左腕 (L)" });
    if (c.gender_type) {
      const gMap = { M: "M 型（男型）", F: "F 型（女型）", N: "N 型（中性）" };
      stats.push({ l: "機體性別", v: gMap[c.gender_type] || c.gender_type });
    }
    if (c.leg_zh) stats.push({ l: "腳部類型", v: `${c.leg_zh}（${c.leg_jp}）` });
    if (c.tactical_supply_zh && c.tactical_supply_zh.length) {
      const label = c.card_type_zh === "戰術卡" ? "戰術費用" : "提供戰術庫存";
      stats.push({ l: label, v: `${c.tactical_supply_zh.join("・")} ×${c.tactical_supply_count || 1}` });
    }
    if (c.robot_zh && c.card_type_zh === "零件卡") {
      stats.push({ l: "所屬機體", v: `${c.robot_zh}（${c.robot_jp}）` });
    }

    const legObj = c.leg_jp ? LEG_EFFECTS[c.leg_jp] : null;
    const legHtml = legObj
      ? `<div class="leg-effect-box">
          <strong>🦿 ${escapeHtml(legObj.label_zh)}腳部效果【${escapeHtml(legObj.ability_zh)}】</strong>
          <div style="margin-top:3px;">${escapeHtml(legObj.effect_zh)}</div>
        </div>`
      : "";

    let skillsHtml = "";
    if (c.skills && c.skills.length) {
      skillsHtml = c.skills
        .map((s) => {
          const catClass = s.category_zh === "行動" ? "skill-cat-action" : "skill-cat-trait";
          const chargeHtml = s.charge ? `<span class="skill-charge">充填 ${escapeHtml(s.charge)}</span>` : "";
          return `
            <div class="skill-card">
              <div class="skill-head">
                <span class="${catClass}">${escapeHtml(s.category_zh)}</span>
                ${chargeHtml}
                <span class="skill-name-zh">${escapeHtml(s.name_zh)}</span>
                <span class="skill-name-jp">（${escapeHtml(s.name_jp)}）</span>
              </div>
              <div class="skill-effect-text">${formatEffectRich(s.effect_zh)}</div>
            </div>
          `;
        })
        .join("");
    } else if (c.effect_zh) {
      skillsHtml = `
        <div class="skill-card">
          <div class="skill-head">
            <span class="skill-cat-action">卡牌效果</span>
          </div>
          <div class="skill-effect-text">${formatEffectRich(c.effect_zh)}</div>
        </div>
      `;
    } else {
      skillsHtml = `<div class="skill-card" style="color:var(--ink-muted);">此卡無主動技能或特性文字，以基礎數值／戰術庫存為主。</div>`;
    }

    const bonusHtml = c.bonus_zh
      ? `<div class="bonus-box">
          <strong>✨ ${escapeHtml(c.bonus_name_zh || "原廠套裝加成")}（${escapeHtml(c.bonus_name_jp || "純正ボーナス")}）</strong>
          <div style="margin-top:3px;">${formatEffectRich(c.bonus_zh)}</div>
        </div>`
      : "";

    const matchedGlossary = extractMatchedGlossary(c);
    const kwHelpHtml = matchedGlossary.length
      ? `<div class="kw-help-list">
          <div style="font-weight:900;margin-bottom:5px;">💡 本卡關鍵字速查</div>
          ${matchedGlossary
            .map(
              (g) => `<div class="kw-help-item"><strong>【${escapeHtml(g.term_zh)}】</strong><span style="opacity:0.75;">（${escapeHtml(g.term_jp)}）</span>：${escapeHtml(g.desc_zh)}</div>`
            )
            .join("")}
        </div>`
      : "";

    // Find related cards (same robot_jp)
    const related = c.robot_jp
      ? CARDS.filter((x) => x.id !== c.id && x.robot_jp === c.robot_jp)
      : [];
    const relatedHtml = related.length
      ? `<div class="related-box">
          <div style="font-size:12.5px;font-weight:900;color:var(--ink-sub);">🔗 同機體關聯卡牌（${escapeHtml(c.robot_zh)}）</div>
          <div class="related-list">
            ${related
              .map(
                (r) => `<button type="button" class="related-chip" data-jump-card="${r.id}">
                  ${escapeHtml(r.name_zh)}${r.part_type ? ` (${r.part_type})` : ""}${r.alpha_or_beta ? ` ${r.alpha_or_beta}` : ""} • ${escapeHtml(r.card_type_zh)}
                </button>`
              )
              .join("")}
          </div>
        </div>`
      : "";

    const jpSkillsText =
      c.skills && c.skills.length
        ? c.skills.map((s) => `[${s.category_jp}${s.charge ? `/充填${s.charge}` : ""}] ${s.name_jp}：${s.effect_jp}`).join("\n")
        : c.effect_jp || "（無效果文字）";

    const typeBadges = (c.types_zh || [])
      .map((t) => `<span class="badge badge-${escapeHtml(t)}">${escapeHtml(t)}</span>`)
      .join("");

    document.getElementById("modal-body").innerHTML = `
      <div class="modal-art-col">
        <img class="modal-card-img" src="${cardImageUrl(c.id)}" alt="${escapeHtml(c.name_zh)}"
          onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
        <div class="card-thumb-fallback" style="display:none;position:static;aspect-ratio:5/7;border-radius:14px;border:1px solid var(--border);">
          <div style="font-weight:900;font-size:16px;">${escapeHtml(c.name_zh)}</div>
          <div style="font-size:12px;margin-top:4px;">${escapeHtml(c.name_jp)}</div>
          <div style="font-size:11px;margin-top:10px;opacity:0.7;">（離線時無法載入原站卡圖）</div>
        </div>
        <div class="modal-art-actions">
          <button type="button" class="btn ${isSaved ? "btn-primary" : ""}" id="modal-fav-btn" data-fav="${c.id}" style="justify-content:center;">
            ${isSaved ? "★ 已加入我的對戰書籤" : "☆ 加入我的對戰書籤"}
          </button>
          <a class="btn" href="https://medarot-island.com/cards/${c.id}" target="_blank" rel="noopener" style="justify-content:center;text-decoration:none;">
            🌐 開啟原站日文頁面 ↗
          </a>
        </div>
      </div>

      <div class="modal-info-col">
        <div class="badge-row" style="margin-bottom:8px;">
          <span class="badge badge-cat">${escapeHtml(c.card_type_zh)}</span>
          ${typeBadges}
          ${c.alpha_or_beta ? `<span class="badge badge-var">${escapeHtml(c.alpha_or_beta)} 版本</span>` : ""}
          ${c.medachange ? `<span class="badge" style="background:#fce7f3;color:#be185d;border-color:#f9a8d4;">徽章變形機體</span>` : ""}
        </div>
        <h2 class="modal-title-zh" id="modal-title">${escapeHtml(c.name_zh)}</h2>
        <div class="modal-title-jp">${escapeHtml(c.name_jp)}${c.model_id ? ` ｜ 型號 ${escapeHtml(c.model_id)}` : ""}</div>

        ${
          stats.length
            ? `<div class="stat-grid">${stats
                .map((s) => `<div class="stat-box"><div class="stat-label">${escapeHtml(s.l)}</div><div class="stat-value">${escapeHtml(s.v)}</div></div>`)
                .join("")}</div>`
            : `<div style="height:12px;"></div>`
        }

        ${legHtml}
        ${skillsHtml}
        ${bonusHtml}
        ${kwHelpHtml}
        ${relatedHtml}

        <details class="jp-details">
          <summary>🇯🇵 查看日文原文對照（供核對 Switch 畫面規則）</summary>
          <div style="margin-top:8px;white-space:pre-line;line-height:1.6;">
            <strong>卡名：</strong>${escapeHtml(c.name_jp)}（${escapeHtml(c.card_type_jp)}）
            ${c.bonus_jp ? `\n<strong>純正ボーナス：</strong>${escapeHtml(c.bonus_jp)}` : ""}
            \n<strong>原文效果：</strong>\n${escapeHtml(jpSkillsText)}
          </div>
        </details>
      </div>
    `;

    // Prev/Next button state
    document.getElementById("modal-prev").disabled = state.modalIndex <= 0;
    document.getElementById("modal-next").disabled = state.modalIndex >= state.modalList.length - 1;
  }

  function renderFilterChips() {
    const ctBox = document.getElementById("filter-card-type");
    const ctCounts = {};
    CARDS.forEach((c) => { ctCounts[c.card_type_zh] = (ctCounts[c.card_type_zh] || 0) + 1; });

    ctBox.innerHTML = `<span class="filter-label">卡片種類</span>` +
      `<button type="button" class="chip ${state.cardTypes.size === 0 ? "active" : ""}" data-ct="">全部 (${CARDS.length})</button>` +
      CARD_TYPES.map((t) =>
        `<button type="button" class="chip ${state.cardTypes.has(t) ? "active" : ""}" data-ct="${escapeHtml(t)}">${escapeHtml(t)} (${ctCounts[t] || 0})</button>`
      ).join("");

    const atBox = document.getElementById("filter-attr-type");
    atBox.innerHTML = `<span class="filter-label">屬性類型</span>` +
      `<button type="button" class="chip ${state.attrTypes.size === 0 ? "active" : ""}" data-at="">全部</button>` +
      ATTR_TYPES.map((a) =>
        `<button type="button" class="chip ${state.attrTypes.has(a.name) ? "active" : ""}" data-at="${a.name}">
          <span class="dot" style="background:${a.color}"></span>${a.name}
        </button>`
      ).join("");

    const kwBox = document.getElementById("filter-keywords");
    kwBox.innerHTML = `<span class="filter-label">關鍵字快篩</span>` +
      QUICK_KEYWORDS.map((kw) =>
        `<button type="button" class="chip ${state.keywords.has(kw) ? "active" : ""}" data-kw-filter="${kw}">【${kw}】</button>`
      ).join("");
  }

  function renderGlossary() {
    // Leg effects
    const legGrid = document.getElementById("leg-effects-grid");
    legGrid.innerHTML = Object.entries(LEG_EFFECTS)
      .map(
        ([jp, obj]) => `
          <div class="glossary-card">
            <div class="glossary-term">${escapeHtml(obj.label_zh)}：${escapeHtml(obj.ability_zh)} <span class="glossary-jp">${escapeHtml(jp)}</span></div>
            <div class="glossary-desc">${escapeHtml(obj.effect_zh)}</div>
          </div>
        `
      )
      .join("");

    renderGlossaryGroups();
  }

  function renderGlossaryGroups() {
    const q = state.glossaryQ.trim().toLowerCase();
    const filtered = GLOSSARY.filter((g) => {
      if (!q) return true;
      return `${g.term_zh} ${g.term_jp} ${g.desc_zh} ${g.category}`.toLowerCase().includes(q);
    });

    const catOrder = [
      "狀態異常",
      "能力與關鍵字",
      "數值條件關鍵字",
      "陷阱（設置物）",
      "裝置（設置物）",
      "其他設置物",
      "其他規則與衍生卡"
    ];
    const grouped = new Map();
    catOrder.forEach((c) => grouped.set(c, []));
    filtered.forEach((g) => {
      if (!grouped.has(g.category)) grouped.set(g.category, []);
      grouped.get(g.category).push(g);
    });

    const container = document.getElementById("glossary-groups");
    let html = "";
    grouped.forEach((items, cat) => {
      if (!items.length) return;
      html += `
        <h3 style="margin:18px 0 10px;font-size:15.5px;font-weight:900;color:var(--main-dark);border-left:4px solid var(--main);padding-left:9px;">
          ${escapeHtml(cat)}（${items.length}）
        </h3>
        <div class="glossary-grid">
          ${items
            .map(
              (g) => `
                <div class="glossary-card">
                  <div class="glossary-term">
                    <span>【${escapeHtml(g.term_zh)}】</span>
                    <span class="glossary-jp">${escapeHtml(g.term_jp)}</span>
                  </div>
                  <div class="glossary-desc">${escapeHtml(g.desc_zh)}</div>
                </div>
              `
            )
            .join("")}
        </div>
      `;
    });

    container.innerHTML = html || `<div class="empty-state">找不到符合「${escapeHtml(state.glossaryQ)}」的術語。</div>`;
  }

  function toggleFav(cardId) {
    if (state.deckIds.has(cardId)) state.deckIds.delete(cardId);
    else state.deckIds.add(cardId);
    saveDeck();
    if (state.tab === "cards") applyFilters();
    if (state.tab === "deck") renderDeckTab();
    const modal = document.getElementById("card-modal");
    if (modal.classList.contains("open") && state.modalList[state.modalIndex]?.id === cardId) {
      renderModalCard(state.modalList[state.modalIndex]);
    }
  }

  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.getElementById("view-cards").style.display = tab === "cards" ? "" : "none";
    document.getElementById("view-deck").style.display = tab === "deck" ? "" : "none";
    document.getElementById("view-glossary").style.display = tab === "glossary" ? "" : "none";
    if (tab === "deck") renderDeckTab();
  }

  function initEvents() {
    // Tabs
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Search
    const searchInput = document.getElementById("search-input");
    const clearBtn = document.getElementById("clear-search");
    searchInput.addEventListener("input", () => {
      state.q = searchInput.value;
      clearBtn.classList.toggle("visible", state.q.length > 0);
      applyFilters();
    });
    clearBtn.addEventListener("click", () => {
      state.q = "";
      searchInput.value = "";
      clearBtn.classList.remove("visible");
      applyFilters();
      searchInput.focus();
    });

    // Toggle advanced
    document.getElementById("toggle-advanced").addEventListener("click", () => {
      document.getElementById("advanced-box").classList.toggle("open");
    });

    // Reset all filters
    document.getElementById("reset-filters").addEventListener("click", () => {
      state.q = "";
      searchInput.value = "";
      clearBtn.classList.remove("visible");
      state.cardTypes.clear();
      state.attrTypes.clear();
      state.keywords.clear();
      state.part = "";
      state.gender = "";
      state.leg = "";
      state.medachange = false;
      state.sort = "id-asc";
      document.getElementById("filter-part").value = "";
      document.getElementById("filter-gender").value = "";
      document.getElementById("filter-leg").value = "";
      document.getElementById("filter-medachange").checked = false;
      document.getElementById("sort-select").value = "id-asc";
      renderFilterChips();
      applyFilters();
    });

    // Print
    document.getElementById("print-current").addEventListener("click", () => window.print());
    document.getElementById("print-deck").addEventListener("click", () => window.print());

    // Filter chips delegation
    document.getElementById("filter-card-type").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ct]");
      if (!btn) return;
      const val = btn.dataset.ct;
      if (!val) state.cardTypes.clear();
      else if (state.cardTypes.has(val)) state.cardTypes.delete(val);
      else state.cardTypes.add(val);
      renderFilterChips();
      applyFilters();
    });

    document.getElementById("filter-attr-type").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-at]");
      if (!btn) return;
      const val = btn.dataset.at;
      if (!val) state.attrTypes.clear();
      else if (state.attrTypes.has(val)) state.attrTypes.delete(val);
      else state.attrTypes.add(val);
      renderFilterChips();
      applyFilters();
    });

    document.getElementById("filter-keywords").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-kw-filter]");
      if (!btn) return;
      const val = btn.dataset.kwFilter;
      if (state.keywords.has(val)) state.keywords.delete(val);
      else state.keywords.add(val);
      renderFilterChips();
      applyFilters();
    });

    // Selects & checkbox
    document.getElementById("filter-part").addEventListener("change", (e) => { state.part = e.target.value; applyFilters(); });
    document.getElementById("filter-gender").addEventListener("change", (e) => { state.gender = e.target.value; applyFilters(); });
    document.getElementById("filter-leg").addEventListener("change", (e) => { state.leg = e.target.value; applyFilters(); });
    document.getElementById("filter-medachange").addEventListener("change", (e) => { state.medachange = e.target.checked; applyFilters(); });
    document.getElementById("sort-select").addEventListener("change", (e) => { state.sort = e.target.value; applyFilters(); });

    // View mode toggle
    document.querySelectorAll(".view-toggle button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.viewMode = btn.dataset.mode;
        document.querySelectorAll(".view-toggle button").forEach((b) => b.classList.toggle("active", b === btn));
        applyFilters();
      });
    });

    // Card click & favorite delegation (both cards & deck containers)
    ["cards-container", "deck-container"].forEach((cid) => {
      document.getElementById(cid).addEventListener("click", (e) => {
        const favBtn = e.target.closest("[data-fav]");
        if (favBtn) {
          e.stopPropagation();
          toggleFav(Number(favBtn.dataset.fav));
          return;
        }
        const item = e.target.closest("[data-id]");
        if (item) {
          openModal(Number(item.dataset.id), item.dataset.ctx);
        }
      });
    });

    // Modal events
    document.getElementById("modal-close").addEventListener("click", closeModal);
    document.getElementById("card-modal").addEventListener("click", (e) => {
      if (e.target.id === "card-modal") closeModal();
    });
    document.getElementById("modal-body").addEventListener("click", (e) => {
      const favBtn = e.target.closest("[data-fav]");
      if (favBtn) { toggleFav(Number(favBtn.dataset.fav)); return; }
      const jumpBtn = e.target.closest("[data-jump-card]");
      if (jumpBtn) {
        const targetId = Number(jumpBtn.dataset.jumpCard);
        const card = CARDS.find((x) => x.id === targetId);
        if (card) {
          state.modalList = CARDS;
          state.modalIndex = CARDS.findIndex((x) => x.id === targetId);
          renderModalCard(card);
        }
      }
    });

    document.getElementById("modal-prev").addEventListener("click", () => {
      if (state.modalIndex > 0) {
        state.modalIndex--;
        renderModalCard(state.modalList[state.modalIndex]);
      }
    });
    document.getElementById("modal-next").addEventListener("click", () => {
      if (state.modalIndex < state.modalList.length - 1) {
        state.modalIndex++;
        renderModalCard(state.modalList[state.modalIndex]);
      }
    });

    document.addEventListener("keydown", (e) => {
      const modal = document.getElementById("card-modal");
      if (!modal.classList.contains("open")) return;
      if (e.key === "Escape") closeModal();
      if (e.key === "ArrowLeft" && state.modalIndex > 0) {
        state.modalIndex--;
        renderModalCard(state.modalList[state.modalIndex]);
      }
      if (e.key === "ArrowRight" && state.modalIndex < state.modalList.length - 1) {
        state.modalIndex++;
        renderModalCard(state.modalList[state.modalIndex]);
      }
    });

    // Deck export/import/clear
    document.getElementById("export-deck").addEventListener("click", () => {
      const code = Array.from(state.deckIds).sort((a, b) => a - b).join(",");
      if (!code) { alert("目前書籤為空。"); return; }
      prompt("複製以下書籤碼即可備份或分享給朋友：", code);
    });
    document.getElementById("import-deck").addEventListener("click", () => {
      const input = prompt("請貼上書籤碼（以逗號分隔的卡牌編號，例如 1,28,29,266）：");
      if (!input) return;
      const validIds = new Set(CARDS.map((c) => c.id));
      const ids = input.split(/[,\s]+/).map(Number).filter((n) => validIds.has(n));
      if (!ids.length) { alert("未偵測到有效的卡牌編號。"); return; }
      ids.forEach((n) => state.deckIds.add(n));
      saveDeck();
      renderDeckTab();
      alert(`已成功匯入 ${ids.length} 張卡牌！`);
    });
    document.getElementById("clear-deck").addEventListener("click", () => {
      if (!state.deckIds.size) return;
      if (confirm("確定要清空所有對戰書籤嗎？")) {
        state.deckIds.clear();
        saveDeck();
        renderDeckTab();
      }
    });

    // Glossary search
    document.getElementById("glossary-search").addEventListener("input", (e) => {
      state.glossaryQ = e.target.value;
      renderGlossaryGroups();
    });
  }

  // Boot
  document.getElementById("tab-total-count").textContent = String(CARDS.length);
  document.getElementById("tab-glossary-count").textContent = String(GLOSSARY.length);
  updateDeckBadge();
  renderFilterChips();
  renderGlossary();
  initEvents();
  applyFilters();
})();
