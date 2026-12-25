(() => {
  const state = {
    categories: [],
    expenses: [],
    habits: [],
    habitLogs: [],
    screentimeLogs: [],
    screentimeColors: {
      Productive: "#10b981",
      Learning: "#6366f1",
      Entertainment: "#f59e0b",
      Social: "#ec4899",
      Communication: "#06b6d4",
    },
    settings: { currency: "$", monthly_budget: "1200", screentime_goal_minutes: "240", theme: "dark" },
    activeTab: "overview",
    selectedHabitColor: "#6366f1",
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function toISODate(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function shiftISO(iso, deltaDays) {
    const [y, m, d] = iso.split("-").map(Number);
    return toISODate(new Date(y, m - 1, d + deltaDays));
  }

  function shortLabel(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function dayLetter(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short" }).slice(0, 2);
  }

  function fmtMoney(val) {
    const cur = state.settings.currency || "$";
    return `${cur}${Number(val || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  function fmtDuration(mins) {
    const m = Math.max(0, Math.round(Number(mins || 0)));
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h === 0) return `${rem}m`;
    return `${h}h ${String(rem).padStart(2, "0")}m`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2600);
  }

  const tooltip = $("#chart-tooltip");
  function bindTooltip(el, text) {
    el.addEventListener("mouseenter", (e) => {
      tooltip.innerHTML = text;
      tooltip.hidden = false;
      positionTooltip(e);
    });
    el.addEventListener("mousemove", positionTooltip);
    el.addEventListener("mouseleave", () => {
      tooltip.hidden = true;
    });
  }

  function positionTooltip(e) {
    const pad = 12;
    const x = Math.min(window.innerWidth - 180, e.clientX + pad);
    const y = Math.max(10, e.clientY - 38);
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  async function loadData() {
    const data = await api("/api/bootstrap");
    state.categories = data.categories || [];
    state.expenses = data.expenses || [];
    state.habits = data.habits || [];
    state.habitLogs = data.habit_logs || [];
    state.screentimeLogs = data.screentime_logs || [];
    if (data.screentime_colors) {
      state.screentimeColors = data.screentime_colors;
    }
    state.settings = { ...state.settings, ...(data.settings || {}) };
    applyTheme(state.settings.theme || "dark");
    renderAll();
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    state.settings.theme = theme;
  }

  /* ---------- STREAK & METRICS HELPERS ---------- */
  function getHabitLogSet(habitId) {
    const set = new Set();
    for (const log of state.habitLogs) {
      if (log.habit_id === habitId && log.completed) {
        set.add(log.date);
      }
    }
    return set;
  }

  function calcStreaks(habitId) {
    const dates = getHabitLogSet(habitId);
    const today = toISODate();
    let current = 0;
    let cursor = dates.has(today) ? today : shiftISO(today, -1);
    while (dates.has(cursor)) {
      current += 1;
      cursor = shiftISO(cursor, -1);
    }

    const sorted = Array.from(dates).sort();
    let best = 0;
    let run = 0;
    let prev = null;
    for (const d of sorted) {
      if (prev && shiftISO(prev, 1) === d) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > best) best = run;
      prev = d;
    }

    return { current, best, totalDays: dates.size, doneToday: dates.has(today) };
  }

  /* ---------- SVG CHARTS ---------- */
  function renderBarChart(container, points, { color = "#6366f1", isPercent = false, isDuration = false, goalValue = 0 } = {}) {
    if (!points.length) {
      container.innerHTML = `<div class="empty-state">No data to chart yet.</div>`;
      return;
    }
    const width = 560;
    const height = 210;
    const padL = 44;
    const padR = 12;
    const padT = 16;
    const padB = 28;
    const chartW = width - padL - padR;
    const chartH = height - padT - padB;

    const peak = Math.max(goalValue || 0, ...points.map((p) => p.value));
    const maxVal = isPercent ? 100 : Math.max(10, peak) * 1.15;
    const step = chartW / points.length;
    const barW = Math.max(6, Math.min(24, step * 0.62));

    let gridSvg = "";
    for (let i = 0; i <= 4; i++) {
      const ratio = i / 4;
      const y = padT + chartH * (1 - ratio);
      const val = maxVal * ratio;
      let label;
      if (isPercent) label = `${Math.round(val)}%`;
      else if (isDuration) label = `${(val / 60).toFixed(1)}h`;
      else label = `${state.settings.currency}${Math.round(val)}`;
      gridSvg += `
        <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="currentColor" stroke-opacity="0.1" />
        <text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="currentColor" fill-opacity="0.55" font-size="10">${escapeHtml(label)}</text>
      `;
    }

    let goalSvg = "";
    if (goalValue > 0 && goalValue <= maxVal) {
      const gy = padT + chartH * (1 - goalValue / maxVal);
      goalSvg = `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${width - padR}" y2="${gy.toFixed(1)}" stroke="#f59e0b" stroke-dasharray="5 4" stroke-width="1.5" />`;
    }

    let barsSvg = "";
    const labelEvery = points.length > 16 ? 5 : points.length > 10 ? 2 : 1;
    points.forEach((p, idx) => {
      const h = Math.max(2, (p.value / maxVal) * chartH);
      const x = padL + idx * step + (step - barW) / 2;
      const y = padT + chartH - h;
      const opacity = p.value === 0 ? 0.16 : 0.92;
      const fillColor = goalValue > 0 && p.value > goalValue ? "#ef4444" : color;
      barsSvg += `
        <rect class="chart-bar" data-idx="${idx}" x="${x.toFixed(1)}" y="${y.toFixed(1)}"
          width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="4"
          fill="${fillColor}" fill-opacity="${opacity}" style="cursor:pointer;transition:opacity .15s" />
      `;
      if (idx % labelEvery === 0 || idx === points.length - 1) {
        barsSvg += `
          <text x="${(x + barW / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle"
            fill="currentColor" fill-opacity="0.55" font-size="10">${escapeHtml(p.short)}</text>
        `;
      }
    });

    container.innerHTML = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${gridSvg}${goalSvg}${barsSvg}</svg>`;
    container.querySelectorAll(".chart-bar").forEach((bar) => {
      const p = points[Number(bar.dataset.idx)];
      let formatted;
      if (isPercent) formatted = `${Math.round(p.value)}% completed`;
      else if (isDuration) formatted = fmtDuration(p.value);
      else formatted = fmtMoney(p.value);
      bindTooltip(bar, `<strong>${escapeHtml(p.label)}</strong><br>${escapeHtml(formatted)}`);
    });
  }

  function renderDonutChart(container, items, { centerSub, formatVal, emptyText }) {
    const grandTotal = items.reduce((s, x) => s + x.total, 0);
    if (!grandTotal) {
      container.innerHTML = `<div class="empty-state" style="width:100%">${escapeHtml(emptyText)}</div>`;
      return;
    }

    const r = 64;
    const circ = 2 * Math.PI * r;
    let offset = 0;
    const slices = items
      .map((item, idx) => {
        const frac = item.total / grandTotal;
        const len = frac * circ;
        const svg = `<circle class="donut-slice" data-idx="${idx}" cx="85" cy="85" r="${r}" fill="none"
          stroke="${item.color}" stroke-width="22" stroke-dasharray="${len.toFixed(2)} ${(circ - len).toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 85 85)" style="cursor:pointer" />`;
        offset += len;
        return svg;
      })
      .join("");

    const legend = items
      .slice(0, 6)
      .map((item) => {
        const pct = Math.round((item.total / grandTotal) * 100);
        return `
          <div class="legend-item">
            <div class="legend-left">
              <span class="dot" style="background:${escapeHtml(item.color)}"></span>
              <span>${escapeHtml(item.name)}</span>
            </div>
            <span class="legend-val">${formatVal(item.total)} (${pct}%)</span>
          </div>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="donut-svg-wrap">
        <svg width="170" height="170" viewBox="0 0 170 170">${slices}</svg>
        <div class="donut-center">
          <strong>${formatVal(grandTotal)}</strong>
          <span>${escapeHtml(centerSub)}</span>
        </div>
      </div>
      <div class="donut-legend">${legend}</div>
    `;

    container.querySelectorAll(".donut-slice").forEach((el) => {
      const item = items[Number(el.dataset.idx)];
      const pct = Math.round((item.total / grandTotal) * 100);
      bindTooltip(el, `<strong>${escapeHtml(item.name)}</strong><br>${formatVal(item.total)} (${pct}%)`);
    });
  }

  function renderCategoryDonut(container, monthExpenses) {
    const totals = new Map();
    for (const exp of monthExpenses) {
      const key = exp.category_name || "Uncategorized";
      const prev = totals.get(key) || { name: key, color: exp.category_color || "#64748b", total: 0 };
      prev.total += Number(exp.amount || 0);
      totals.set(key, prev);
    }
    const items = Array.from(totals.values()).sort((a, b) => b.total - a.total);
    renderDonutChart(container, items, {
      centerSub: "This Month",
      formatVal: fmtMoney,
      emptyText: "No expenses logged this month yet.",
    });
  }

  /* ---------- RENDER VIEWS ---------- */
  function renderAll() {
    populateSelects();
    renderOverview();
    renderExpensesTab();
    renderHabitsTab();
    renderScreentimeTab();
  }

  function populateSelects() {
    const expCat = $("#exp-category");
    const filterCat = $("#filter-category");
    const curFilter = filterCat.value || "all";

    expCat.innerHTML = state.categories
      .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
      .join("");

    filterCat.innerHTML =
      `<option value="all">All Categories</option>` +
      state.categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
    filterCat.value = Array.from(filterCat.options).some((o) => o.value === curFilter) ? curFilter : "all";
  }

  function renderOverview() {
    const today = toISODate();
    const monthPrefix = today.slice(0, 7);

    const todaySpend = state.expenses
      .filter((e) => e.date === today)
      .reduce((s, e) => s + Number(e.amount), 0);

    const monthExpenses = state.expenses.filter((e) => e.date.startsWith(monthPrefix));
    const monthSpend = monthExpenses.reduce((s, e) => s + Number(e.amount), 0);
    const budget = Math.max(0, Number(state.settings.monthly_budget || 0));
    const budgetPct = budget > 0 ? Math.min(100, Math.round((monthSpend / budget) * 100)) : 0;
    const overBudget = budget > 0 && monthSpend > budget;

    const streaks = state.habits.map((h) => calcStreaks(h.id));
    const topStreak = streaks.reduce((m, s) => Math.max(m, s.current), 0);
    const doneTodayCount = streaks.filter((s) => s.doneToday).length;

    const stGoal = Math.max(1, Number(state.settings.screentime_goal_minutes || 240));
    const todayStLogs = state.screentimeLogs.filter((l) => l.date === today);
    const todayStMins = todayStLogs.reduce((s, l) => s + Number(l.minutes || 0), 0);
    const stPct = Math.min(100, Math.round((todayStMins / stGoal) * 100));
    const overSt = todayStMins > stGoal;

    $("#overview-kpis").innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">Today’s Spend</span>
        <span class="kpi-value">${fmtMoney(todaySpend)}</span>
        <span class="kpi-meta">${state.expenses.filter((e) => e.date === today).length} entries today</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">This Month</span>
        <span class="kpi-value">${fmtMoney(monthSpend)}</span>
        <span class="kpi-meta">${budget > 0 ? `${budgetPct}% of ${fmtMoney(budget)} budget` : "No monthly budget set"}</span>
        ${budget > 0 ? `<div class="progress-track"><div class="progress-fill ${overBudget ? "over" : ""}" style="width:${budgetPct}%"></div></div>` : ""}
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Best Active Streak</span>
        <span class="kpi-value">${topStreak} day${topStreak === 1 ? "" : "s"}</span>
        <span class="kpi-meta">Across ${state.habits.length} tracked habit${state.habits.length === 1 ? "" : "s"}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Today’s Habits</span>
        <span class="kpi-value">${doneTodayCount} / ${state.habits.length}</span>
        <span class="kpi-meta">${state.habits.length && doneTodayCount === state.habits.length ? "All goals complete!" : "Tap below to check in"}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Today’s Screentime</span>
        <span class="kpi-value">${fmtDuration(todayStMins)}</span>
        <span class="kpi-meta">${stPct}% of ${fmtDuration(stGoal)} daily limit</span>
        <div class="progress-track"><div class="progress-fill ${overSt ? "over" : ""}" style="width:${stPct}%"></div></div>
      </div>
    `;

    // 14-day spend chart
    const pts14 = [];
    let total14 = 0;
    for (let i = 13; i >= 0; i--) {
      const iso = shiftISO(today, -i);
      const val = state.expenses
        .filter((e) => e.date === iso)
        .reduce((s, e) => s + Number(e.amount), 0);
      total14 += val;
      pts14.push({ iso, label: shortLabel(iso), short: shortLabel(iso).split(" ")[1], value: val });
    }
    $("#trend-total-pill").textContent = fmtMoney(total14);
    renderBarChart($("#overview-spend-chart"), pts14, { color: "#6366f1" });
    renderCategoryDonut($("#overview-donut-chart"), monthExpenses);

    $("#today-date-label").textContent = `Check in for ${shortLabel(today)}`;
    const habitsWrap = $("#overview-habits-list");
    if (!state.habits.length) {
      habitsWrap.innerHTML = `<div class="empty-state">No habits yet. Click "+ New Habit" to start a study streak!</div>`;
    } else {
      habitsWrap.innerHTML = state.habits
        .map((h) => {
          const st = calcStreaks(h.id);
          return `
            <div class="list-row">
              <div class="row-left">
                <button class="habit-check-btn ${st.doneToday ? "done" : ""}" data-toggle-habit="${h.id}"
                  style="${st.doneToday ? `background:${escapeHtml(h.color)}` : ""}" title="Toggle today">
                  ${st.doneToday ? "✓" : ""}
                </button>
                <div>
                  <div class="row-title">${escapeHtml(h.name)}</div>
                  <div class="row-meta">${escapeHtml(h.category)} · ${h.goal_minutes} mins/day</div>
                </div>
              </div>
              <span class="streak-badge">🔥 ${st.current}d streak</span>
            </div>
          `;
        })
        .join("");
    }

    const recentWrap = $("#overview-recent-expenses");
    if (!state.expenses.length) {
      recentWrap.innerHTML = `<div class="empty-state">No expenses logged yet. Click "+ Expense" to add your first entry.</div>`;
    } else {
      recentWrap.innerHTML = state.expenses
        .slice(0, 5)
        .map(
          (e) => `
          <div class="list-row">
            <div class="row-left">
              <span class="dot" style="background:${escapeHtml(e.category_color || "#64748b")}"></span>
              <div>
                <div class="row-title">${escapeHtml(e.title)}</div>
                <div class="row-meta">${escapeHtml(e.category_name || "Uncategorized")} · ${shortLabel(e.date)}</div>
              </div>
            </div>
            <span class="row-amount">${fmtMoney(e.amount)}</span>
          </div>
        `
        )
        .join("");
    }

    const stSummaryWrap = $("#overview-screentime-summary");
    if (!todayStLogs.length) {
      stSummaryWrap.innerHTML = `<div class="empty-state" style="grid-column:1/-1">No screentime logged today. Click "+ Screentime" to record your first session.</div>`;
    } else {
      const byCat = new Map();
      for (const l of todayStLogs) {
        byCat.set(l.category, (byCat.get(l.category) || 0) + Number(l.minutes || 0));
      }
      stSummaryWrap.innerHTML = Array.from(byCat.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([cat, mins]) => {
          const color = state.screentimeColors[cat] || "#6366f1";
          const pct = todayStMins ? Math.round((mins / todayStMins) * 100) : 0;
          return `
            <div class="screentime-pill-card">
              <div class="screentime-pill-top">
                <span><span class="dot" style="display:inline-block;margin-right:6px;background:${escapeHtml(color)}"></span>${escapeHtml(cat)}</span>
                <span>${pct}%</span>
              </div>
              <div class="screentime-pill-val">${fmtDuration(mins)}</div>
            </div>
          `;
        })
        .join("");
    }
  }

  function renderExpensesTab() {
    const today = toISODate();
    const monthPrefix = today.slice(0, 7);

    // 30-day trend chart
    const pts30 = [];
    for (let i = 29; i >= 0; i--) {
      const iso = shiftISO(today, -i);
      const val = state.expenses
        .filter((e) => e.date === iso)
        .reduce((s, e) => s + Number(e.amount), 0);
      pts30.push({ iso, label: shortLabel(iso), short: shortLabel(iso), value: val });
    }
    renderBarChart($("#expenses-trend-chart"), pts30, { color: "#06b6d4" });

    // Category budgets
    const monthExpenses = state.expenses.filter((e) => e.date.startsWith(monthPrefix));
    const budgetsWrap = $("#category-budgets-list");
    if (!state.categories.length) {
      budgetsWrap.innerHTML = `<div class="empty-state">No categories created.</div>`;
    } else {
      budgetsWrap.innerHTML = state.categories
        .map((c) => {
          const spent = monthExpenses
            .filter((e) => e.category_id === c.id)
            .reduce((s, e) => s + Number(e.amount), 0);
          const budget = Number(c.budget || 0);
          const pct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
          const over = budget > 0 && spent > budget;
          return `
            <div class="budget-item">
              <div class="budget-top">
                <span><span class="dot" style="display:inline-block;margin-right:6px;background:${escapeHtml(c.color)}"></span>${escapeHtml(c.name)}</span>
                <span style="font-variant-numeric:tabular-nums"><strong>${fmtMoney(spent)}</strong> ${budget > 0 ? `/ ${fmtMoney(budget)}` : ""}</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill ${over ? "over" : ""}" style="width:${budget > 0 ? pct : 0}%;${!over ? `background:${escapeHtml(c.color)}` : ""}"></div>
              </div>
            </div>
          `;
        })
        .join("");
    }

    // Filtered table
    const query = ($("#filter-search").value || "").trim().toLowerCase();
    const catFilter = $("#filter-category").value;
    const rangeFilter = $("#filter-range").value;

    const filtered = state.expenses.filter((e) => {
      if (catFilter !== "all" && String(e.category_id) !== String(catFilter)) return false;
      if (query) {
        const hay = `${e.title} ${e.notes} ${e.category_name || ""}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      if (rangeFilter === "7") return e.date >= shiftISO(today, -6);
      if (rangeFilter === "30") return e.date >= shiftISO(today, -29);
      if (rangeFilter === "month") return e.date.startsWith(monthPrefix);
      return true;
    });

    const filteredSum = filtered.reduce((s, e) => s + Number(e.amount), 0);
    $("#expense-count-sub").textContent = `${filtered.length} transaction${filtered.length === 1 ? "" : "s"} · Total ${fmtMoney(filteredSum)}`;

    const tbody = $("#expenses-table-body");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state">No matching expenses found.</div></td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map(
        (e) => `
        <tr>
          <td>${shortLabel(e.date)}</td>
          <td><strong>${escapeHtml(e.title)}</strong></td>
          <td>
            <span class="cat-badge">
              <span class="dot" style="background:${escapeHtml(e.category_color || "#64748b")}"></span>
              ${escapeHtml(e.category_name || "Uncategorized")}
            </span>
          </td>
          <td class="row-meta">${escapeHtml(e.notes || "—")}</td>
          <td class="num">${fmtMoney(e.amount)}</td>
          <td class="actions-col">
            <button class="mini-btn" data-edit-exp="${e.id}">Edit</button>
            <button class="mini-btn del" data-del-exp="${e.id}">Delete</button>
          </td>
        </tr>
      `
      )
      .join("");
  }

  function renderHabitsTab() {
    const today = toISODate();
    const grid = $("#habits-cards-grid");

    if (!state.habits.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">No habits tracked yet. Create one to start building study streaks!</div>`;
    } else {
      const last7 = Array.from({ length: 7 }, (_, i) => shiftISO(today, i - 6));
      grid.innerHTML = state.habits
        .map((h) => {
          const st = calcStreaks(h.id);
          const logSet = getHabitLogSet(h.id);
          const totalMins = st.totalDays * Number(h.goal_minutes || 0);
          const strip = last7
            .map((iso) => {
              const done = logSet.has(iso);
              return `
                <button class="day-pill ${done ? "done" : ""}" data-toggle-habit="${h.id}" data-date="${iso}"
                  style="${done ? `background:${escapeHtml(h.color)}` : ""}" title="${shortLabel(iso)}">
                  <span>${dayLetter(iso)}</span>
                  <strong>${iso.slice(8)}</strong>
                </button>
              `;
            })
            .join("");

          return `
            <div class="habit-card">
              <div class="habit-card-top">
                <div>
                  <span class="habit-tag" style="background:${escapeHtml(h.color)}22;color:${escapeHtml(h.color)}">${escapeHtml(h.category)} · ${h.goal_minutes}m/day</span>
                  <h3>${escapeHtml(h.name)}</h3>
                </div>
                <div style="display:flex;gap:6px;align-items:center">
                  <button class="btn ${st.doneToday ? "btn-secondary" : "btn-primary"}" data-toggle-habit="${h.id}">
                    ${st.doneToday ? "✓ Done Today" : "Check In"}
                  </button>
                  <button class="mini-btn del" data-del-habit="${h.id}" title="Delete habit">✕</button>
                </div>
              </div>
              <div class="habit-stats">
                <div class="habit-stat"><span>Current Streak</span><strong>🔥 ${st.current}d</strong></div>
                <div class="habit-stat"><span>Best Streak</span><strong>🏆 ${st.best}d</strong></div>
                <div class="habit-stat"><span>Total Logged</span><strong>${totalMins} mins</strong></div>
              </div>
              <div class="week-strip">${strip}</div>
            </div>
          `;
        })
        .join("");
    }

    // 12-week heatmap (84 days ending today)
    const countByDate = new Map();
    for (const log of state.habitLogs) {
      if (log.completed) {
        countByDate.set(log.date, (countByDate.get(log.date) || 0) + 1);
      }
    }
    const maxHabits = Math.max(1, state.habits.length);
    const cells = [];
    for (let i = 83; i >= 0; i--) {
      const iso = shiftISO(today, -i);
      const count = countByDate.get(iso) || 0;
      const ratio = count / maxHabits;
      const lvl = count === 0 ? 0 : ratio <= 0.25 ? 1 : ratio <= 0.5 ? 2 : ratio <= 0.75 ? 3 : 4;
      cells.push(`<span class="hm-cell lvl-${lvl}" data-date="${iso}" data-count="${count}"></span>`);
    }
    const hmWrap = $("#habits-heatmap");
    hmWrap.innerHTML = `<div class="heatmap-grid">${cells.join("")}</div>`;
    hmWrap.querySelectorAll(".hm-cell").forEach((cell) => {
      const c = Number(cell.dataset.count);
      bindTooltip(cell, `<strong>${shortLabel(cell.dataset.date)}</strong><br>${c} session${c === 1 ? "" : "s"} completed`);
    });

    // 14-day completion % chart
    const ratePts = [];
    for (let i = 13; i >= 0; i--) {
      const iso = shiftISO(today, -i);
      const count = countByDate.get(iso) || 0;
      const pct = state.habits.length ? Math.min(100, (count / state.habits.length) * 100) : 0;
      ratePts.push({ iso, label: shortLabel(iso), short: shortLabel(iso).split(" ")[1], value: pct });
    }
    renderBarChart($("#habits-rate-chart"), ratePts, { color: "#10b981", isPercent: true });
  }

  function renderScreentimeTab() {
    const today = toISODate();
    const stGoal = Math.max(1, Number(state.settings.screentime_goal_minutes || 240));
    $("#screentime-goal-pill").textContent = `Limit: ${fmtDuration(stGoal)}/day`;

    const todayMins = state.screentimeLogs
      .filter((l) => l.date === today)
      .reduce((s, l) => s + Number(l.minutes || 0), 0);
    const todayPct = Math.min(100, Math.round((todayMins / stGoal) * 100));
    const overToday = todayMins > stGoal;

    const last7Cutoff = shiftISO(today, -6);
    const logs7 = state.screentimeLogs.filter((l) => l.date >= last7Cutoff);
    const total7Mins = logs7.reduce((s, l) => s + Number(l.minutes || 0), 0);
    const avg7Mins = Math.round(total7Mins / 7);

    const prod7Mins = logs7
      .filter((l) => l.category === "Productive" || l.category === "Learning")
      .reduce((s, l) => s + Number(l.minutes || 0), 0);
    const prodPct = total7Mins ? Math.round((prod7Mins / total7Mins) * 100) : 0;

    const appTotals = new Map();
    for (const l of logs7) {
      appTotals.set(l.app_name, (appTotals.get(l.app_name) || 0) + Number(l.minutes || 0));
    }
    const topAppEntry = Array.from(appTotals.entries()).sort((a, b) => b[1] - a[1])[0];

    $("#screentime-kpis").innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">Today’s Screentime</span>
        <span class="kpi-value">${fmtDuration(todayMins)}</span>
        <span class="kpi-meta">${todayPct}% of ${fmtDuration(stGoal)} daily limit</span>
        <div class="progress-track"><div class="progress-fill ${overToday ? "over" : ""}" style="width:${todayPct}%"></div></div>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">7-Day Daily Avg</span>
        <span class="kpi-value">${fmtDuration(avg7Mins)}</span>
        <span class="kpi-meta">${fmtDuration(total7Mins)} total this week</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Productive Focus</span>
        <span class="kpi-value">${prodPct}%</span>
        <span class="kpi-meta">${fmtDuration(prod7Mins)} Productive &amp; Learning</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Top App (7d)</span>
        <span class="kpi-value" style="font-size:1.3rem">${escapeHtml(topAppEntry ? topAppEntry[0] : "—")}</span>
        <span class="kpi-meta">${topAppEntry ? `${fmtDuration(topAppEntry[1])} logged` : "No recent logs"}</span>
      </div>
    `;

    // 14-day screentime bar chart
    const pts14 = [];
    for (let i = 13; i >= 0; i--) {
      const iso = shiftISO(today, -i);
      const mins = state.screentimeLogs
        .filter((l) => l.date === iso)
        .reduce((s, l) => s + Number(l.minutes || 0), 0);
      pts14.push({ iso, label: shortLabel(iso), short: shortLabel(iso).split(" ")[1], value: mins });
    }
    renderBarChart($("#screentime-trend-chart"), pts14, {
      color: "#8b5cf6",
      isDuration: true,
      goalValue: stGoal,
    });

    // 30-day category donut
    const cutoff30 = shiftISO(today, -29);
    const logs30 = state.screentimeLogs.filter((l) => l.date >= cutoff30);
    const catMap = new Map();
    for (const l of logs30) {
      const prev = catMap.get(l.category) || {
        name: l.category,
        color: state.screentimeColors[l.category] || "#64748b",
        total: 0,
      };
      prev.total += Number(l.minutes || 0);
      catMap.set(l.category, prev);
    }
    renderDonutChart(
      $("#screentime-donut-chart"),
      Array.from(catMap.values()).sort((a, b) => b.total - a.total),
      {
        centerSub: "Last 30 Days",
        formatVal: fmtDuration,
        emptyText: "No screentime logs in the last 30 days.",
      }
    );

    // Filtered logs table
    const query = ($("#st-filter-search").value || "").trim().toLowerCase();
    const catFilter = $("#st-filter-category").value;
    const rangeFilter = $("#st-filter-range").value;

    const filtered = state.screentimeLogs.filter((l) => {
      if (catFilter !== "all" && l.category !== catFilter) return false;
      if (query) {
        const hay = `${l.app_name} ${l.notes} ${l.category}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      if (rangeFilter === "today") return l.date === today;
      if (rangeFilter === "7") return l.date >= shiftISO(today, -6);
      if (rangeFilter === "30") return l.date >= cutoff30;
      return true;
    });

    const totalFilteredMins = filtered.reduce((s, l) => s + Number(l.minutes || 0), 0);
    $("#screentime-count-sub").textContent = `${filtered.length} session${filtered.length === 1 ? "" : "s"} · Total ${fmtDuration(totalFilteredMins)}`;

    const tbody = $("#screentime-table-body");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state">No matching screentime sessions found.</div></td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((l) => {
        const color = state.screentimeColors[l.category] || "#64748b";
        return `
          <tr>
            <td>${shortLabel(l.date)}</td>
            <td><strong>${escapeHtml(l.app_name)}</strong></td>
            <td>
              <span class="cat-badge">
                <span class="dot" style="background:${escapeHtml(color)}"></span>
                ${escapeHtml(l.category)}
              </span>
            </td>
            <td class="row-meta">${escapeHtml(l.notes || "—")}</td>
            <td class="num">${fmtDuration(l.minutes)}</td>
            <td class="actions-col">
              <button class="mini-btn" data-edit-st="${l.id}">Edit</button>
              <button class="mini-btn del" data-del-st="${l.id}">Delete</button>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  /* ---------- MODALS & ACTIONS ---------- */
  function openModal(id) {
    const el = $(`#${id}`);
    el.classList.add("open");
    el.setAttribute("aria-hidden", "false");
  }

  function closeModal(id) {
    const el = $(`#${id}`);
    el.classList.remove("open");
    el.setAttribute("aria-hidden", "true");
  }

  function switchTab(tab) {
    state.activeTab = tab;
    $$(".nav-tab").forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    $$(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${tab}`);
    });
  }

  function openExpenseModal(exp = null) {
    $("#exp-id").value = exp ? exp.id : "";
    $("#expense-modal-title").textContent = exp ? "Edit Expense" : "Log Expense";
    $("#exp-submit-btn").textContent = exp ? "Update Expense" : "Save Expense";
    $("#exp-title").value = exp ? exp.title : "";
    $("#exp-amount").value = exp ? exp.amount : "";
    $("#exp-date").value = exp ? exp.date : toISODate();
    $("#exp-category").value = exp && exp.category_id ? exp.category_id : (state.categories[0]?.id || "");
    $("#exp-notes").value = exp ? exp.notes : "";
    openModal("modal-expense");
  }

  function openScreentimeModal(entry = null) {
    $("#st-id").value = entry ? entry.id : "";
    $("#screentime-modal-title").textContent = entry ? "Edit Screentime" : "Log Screentime";
    $("#st-submit-btn").textContent = entry ? "Update Screentime" : "Save Screentime";
    $("#st-app").value = entry ? entry.app_name : "";
    $("#st-minutes").value = entry ? entry.minutes : "45";
    $("#st-date").value = entry ? entry.date : toISODate();
    $("#st-category").value = entry ? entry.category : "Productive";
    $("#st-notes").value = entry ? entry.notes : "";
    openModal("modal-screentime");
  }

  function bindEvents() {
    $$(".nav-tab").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
    $$("[data-jump]").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.jump)));
    $$(".modal-close").forEach((btn) => btn.addEventListener("click", () => closeModal(btn.dataset.close)));
    $$(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) closeModal(bd.id);
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        $$(".modal-backdrop.open").forEach((bd) => closeModal(bd.id));
      }
    });

    $("#btn-open-expense").addEventListener("click", () => openExpenseModal());
    $("#btn-open-expense-2").addEventListener("click", () => openExpenseModal());
    $("#btn-open-habit").addEventListener("click", () => openModal("modal-habit"));
    $("#btn-open-habit-2").addEventListener("click", () => openModal("modal-habit"));
    $("#btn-open-screentime").addEventListener("click", () => openScreentimeModal());
    $("#btn-open-screentime-2").addEventListener("click", () => openScreentimeModal());
    $("#btn-open-category").addEventListener("click", () => openModal("modal-category"));

    $("#st-presets").addEventListener("click", (e) => {
      const chip = e.target.closest(".preset-chip");
      if (!chip) return;
      $("#st-minutes").value = chip.dataset.mins;
    });

    $("#btn-open-settings").addEventListener("click", () => {
      $("#set-currency").value = state.settings.currency || "$";
      $("#set-budget").value = state.settings.monthly_budget || "1200";
      $("#set-st-goal").value = state.settings.screentime_goal_minutes || "240";
      openModal("modal-settings");
    });

    $("#btn-theme-toggle").addEventListener("click", async () => {
      const next = state.settings.theme === "dark" ? "light" : "dark";
      applyTheme(next);
      await api("/api/settings", { method: "PUT", body: JSON.stringify({ theme: next }) });
    });

    $("#habit-color-swatches").addEventListener("click", (e) => {
      const sw = e.target.closest(".swatch");
      if (!sw) return;
      $$("#habit-color-swatches .swatch").forEach((s) => s.classList.remove("active"));
      sw.classList.add("active");
      state.selectedHabitColor = sw.dataset.color;
    });

    // Forms
    $("#form-expense").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = $("#exp-id").value;
      const payload = {
        title: $("#exp-title").value.trim(),
        amount: parseFloat($("#exp-amount").value),
        date: $("#exp-date").value,
        category_id: Number($("#exp-category").value) || null,
        notes: $("#exp-notes").value.trim(),
      };
      if (id) {
        await api(`/api/expenses/${id}`, { method: "PUT", body: JSON.stringify(payload) });
        showToast("Expense updated");
      } else {
        await api("/api/expenses", { method: "POST", body: JSON.stringify(payload) });
        showToast("Expense logged");
      }
      closeModal("modal-expense");
      await loadData();
    });

    $("#form-habit").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        name: $("#habit-name").value.trim(),
        category: $("#habit-category").value,
        goal_minutes: Number($("#habit-minutes").value) || 30,
        color: state.selectedHabitColor,
      };
      await api("/api/habits", { method: "POST", body: JSON.stringify(payload) });
      $("#form-habit").reset();
      closeModal("modal-habit");
      showToast("Habit created");
      await loadData();
    });

    $("#form-category").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/categories", {
          method: "POST",
          body: JSON.stringify({
            name: $("#cat-name").value.trim(),
            budget: Number($("#cat-budget").value) || 0,
            color: $("#cat-color").value,
          }),
        });
        $("#form-category").reset();
        closeModal("modal-category");
        showToast("Category added");
        await loadData();
      } catch (err) {
        showToast(err.message);
      }
    });

    $("#form-screentime").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = $("#st-id").value;
      const payload = {
        app_name: $("#st-app").value.trim(),
        minutes: Number($("#st-minutes").value),
        date: $("#st-date").value,
        category: $("#st-category").value,
        notes: $("#st-notes").value.trim(),
      };
      if (id) {
        await api(`/api/screentime/${id}`, { method: "PUT", body: JSON.stringify(payload) });
        showToast("Screentime updated");
      } else {
        await api("/api/screentime", { method: "POST", body: JSON.stringify(payload) });
        showToast("Screentime logged");
      }
      closeModal("modal-screentime");
      await loadData();
    });

    $("#form-settings").addEventListener("submit", async (e) => {
      e.preventDefault();
      await api("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          currency: $("#set-currency").value,
          monthly_budget: $("#set-budget").value,
          screentime_goal_minutes: $("#set-st-goal").value,
        }),
      });
      closeModal("modal-settings");
      showToast("Settings saved");
      await loadData();
    });

    // Filters
    ["#filter-search", "#filter-category", "#filter-range"].forEach((sel) => {
      $(sel).addEventListener("input", renderExpensesTab);
      $(sel).addEventListener("change", renderExpensesTab);
    });
    ["#st-filter-search", "#st-filter-category", "#st-filter-range"].forEach((sel) => {
      $(sel).addEventListener("input", renderScreentimeTab);
      $(sel).addEventListener("change", renderScreentimeTab);
    });

    // Delegated clicks for edit/delete/toggle
    document.addEventListener("click", async (e) => {
      const toggleBtn = e.target.closest("[data-toggle-habit]");
      if (toggleBtn) {
        const hid = Number(toggleBtn.dataset.toggleHabit);
        const dt = toggleBtn.dataset.date || toISODate();
        const res = await api(`/api/habits/${hid}/toggle`, {
          method: "POST",
          body: JSON.stringify({ date: dt }),
        });
        showToast(res.completed ? "Session logged! Keep the streak going." : "Check-in removed");
        await loadData();
        return;
      }

      const editExp = e.target.closest("[data-edit-exp]");
      if (editExp) {
        const id = Number(editExp.dataset.editExp);
        const exp = state.expenses.find((x) => x.id === id);
        if (exp) openExpenseModal(exp);
        return;
      }

      const delExp = e.target.closest("[data-del-exp]");
      if (delExp) {
        const id = Number(delExp.dataset.delExp);
        await api(`/api/expenses/${id}`, { method: "DELETE" });
        showToast("Expense deleted");
        await loadData();
        return;
      }

      const delHabit = e.target.closest("[data-del-habit]");
      if (delHabit) {
        const id = Number(delHabit.dataset.delHabit);
        await api(`/api/habits/${id}`, { method: "DELETE" });
        showToast("Habit deleted");
        await loadData();
        return;
      }

      const editSt = e.target.closest("[data-edit-st]");
      if (editSt) {
        const id = Number(editSt.dataset.editSt);
        const entry = state.screentimeLogs.find((x) => x.id === id);
        if (entry) openScreentimeModal(entry);
        return;
      }

      const delSt = e.target.closest("[data-del-st]");
      if (delSt) {
        const id = Number(delSt.dataset.delSt);
        await api(`/api/screentime/${id}`, { method: "DELETE" });
        showToast("Screentime entry deleted");
        await loadData();
      }
    });

    $("#btn-export-screentime-csv").addEventListener("click", () => {
      const rows = [["Date", "App", "Category", "Minutes", "Notes"]];
      for (const l of state.screentimeLogs) {
        rows.push([
          l.date,
          `"${String(l.app_name).replace(/"/g, '""')}"`,
          `"${String(l.category).replace(/"/g, '""')}"`,
          l.minutes,
          `"${String(l.notes || "").replace(/"/g, '""')}"`,
        ]);
      }
      const blob = new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `pulse-screentime-${toISODate()}.csv`;
      a.click();
      showToast("Screentime CSV exported");
    });

    // Export & Reset
    $("#btn-export-csv").addEventListener("click", () => {
      const rows = [["Date", "Title", "Category", "Amount", "Notes"]];
      for (const e of state.expenses) {
        rows.push([
          e.date,
          `"${String(e.title).replace(/"/g, '""')}"`,
          `"${String(e.category_name || "").replace(/"/g, '""')}"`,
          e.amount,
          `"${String(e.notes || "").replace(/"/g, '""')}"`,
        ]);
      }
      const blob = new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `pulse-expenses-${toISODate()}.csv`;
      a.click();
      showToast("CSV exported");
    });

    $("#btn-export-json").addEventListener("click", async () => {
      const data = await api("/api/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `pulse-backup-${toISODate()}.json`;
      a.click();
      showToast("JSON backup downloaded");
    });

    $("#btn-restore-demo").addEventListener("click", async () => {
      await api("/api/reset", { method: "POST", body: JSON.stringify({ mode: "demo" }) });
      closeModal("modal-settings");
      showToast("Sample data restored");
      await loadData();
    });

    $("#btn-clear-all").addEventListener("click", async () => {
      await api("/api/reset", { method: "POST", body: JSON.stringify({ mode: "empty" }) });
      closeModal("modal-settings");
      showToast("All expenses and habits cleared");
      await loadData();
    });
  }

  bindEvents();
  loadData().catch((err) => {
    showToast(`Failed to connect: ${err.message}`);
  });
})();
