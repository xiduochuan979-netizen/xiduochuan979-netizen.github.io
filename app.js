// 所有账单都保存在当前浏览器，不会上传到服务器。
const STORAGE_KEY = "xiaozhangben.transactions.v1";
const appVersion = new URL(document.currentScript.src).searchParams.get("v");
document.querySelector("#app-version").textContent = `v${appVersion}`;
const CATEGORIES = {
  expense: ["餐饮", "工作", "生活", "娱乐", "其他"],
  income: ["工资", "奖金", "兼职", "理财", "其他"],
};
// 分类颜色跟随名称，即使不同月份的消费排名改变也能对照。
const CATEGORY_COLORS = {
  餐饮: "#f37c63", 工作: "#8661d6", 生活: "#27a88f", 娱乐: "#db639f", 其他: "#627492",
};
const MONTH_COLORS = [
  "#8661d6", "#27a88f", "#f37c63", "#4897dd", "#edb23d", "#db639f",
  "#5370ad", "#8cb54b", "#ba5073", "#47bfcd", "#e18b36", "#52627c",
];

const form = document.querySelector("#transaction-form");
const amountInput = document.querySelector("#amount");
const amountError = document.querySelector("#amount-error");
const noteInput = document.querySelector("#note");
const categoryGrid = document.querySelector("#category-grid");
const list = document.querySelector("#transaction-list");
const emptyState = document.querySelector("#empty-state");
const importText = document.querySelector("#import-text");
const importButton = document.querySelector("#import-button");
const importStatus = document.querySelector("#import-status");
const monthCalendar = document.querySelector("#month-calendar");
const daySheet = document.querySelector("#day-sheet");
const searchInput = document.querySelector("#transaction-search");
const clearDateFilter = document.querySelector("#clear-date-filter");
const yearView = document.querySelector("#year-view");
const entryPage = document.querySelector("#entry-page");
const statsPage = document.querySelector("#stats-page");
const pages = document.querySelector(".pages");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const moneyFormat = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const billTimeFormat = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
let transactions = loadTransactions();
const now = new Date();
let calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1);
let selectedDateKey = "";

// localStorage 可能被手动修改；读取时只接受结构正确的记录。
function loadTransactions() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(value)
      ? value.filter((item) => item && typeof item.id === "string" && Number.isInteger(item.amountCents) && item.amountCents > 0)
      : [];
  } catch {
    return [];
  }
}

function saveTransactions() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
    return true;
  } catch {
    alert("保存失败，请检查 Safari 是否还有可用存储空间。");
    return false;
  }
}

// 用整数“分”保存金额，避免 0.1 + 0.2 之类的浮点误差。
function parseAmount(value) {
  const match = value.trim().match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return cents > 0 ? cents : null;
}

function formatMoney(cents) {
  return `¥${moneyFormat.format(cents / 100)}`;
}

// 旧账保留原始分类用于显示和去重，查询和统计时统一归入生活。
function categoryGroup({ type, category }) {
  return type === "expense" && ["交通", "购物", "居住"].includes(category) ? "生活" : category;
}

// 解析从账单列表复制出的文字；不带年份的近期记录按当前年（跨年时按上一年）处理。
function parseImportedTransactions(text, now = new Date()) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && line !== "×");
  const items = [];

  lines.forEach((line, index) => {
    const amountMatch = line.match(/^([+−-])\s*¥\s*([\d,]+(?:\.\d{1,2})?)$/);
    const dateMatch = lines[index - 1]?.match(/^(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})(?:\s*·\s*(.*))?$/);
    if (!amountMatch || !dateMatch || index < 2) return;

    const type = amountMatch[1] === "+" ? "income" : "expense";
    const category = lines[index - 2];
    const amountCents = parseAmount(amountMatch[2].replaceAll(",", ""));
    const [, monthText, dayText, hourText, minuteText, note = ""] = dateMatch;
    const month = Number(monthText);
    const day = Number(dayText);
    const hour = Number(hourText);
    const minute = Number(minuteText);
    if (!amountCents || !CATEGORIES[type].includes(categoryGroup({ type, category })) || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return;

    const createdAt = new Date(now.getFullYear(), month - 1, day, hour, minute);
    if (createdAt.getMonth() !== month - 1 || createdAt.getDate() !== day) return;
    if (createdAt.getTime() > now.getTime() + 86400000) createdAt.setFullYear(createdAt.getFullYear() - 1);
    items.push({ id: crypto.randomUUID(), type, amountCents, category, note: note.trim().slice(0, 60), createdAt: createdAt.toISOString() });
  });

  return items;
}

function transactionMinuteKey(item) {
  const date = new Date(item.createdAt);
  return [item.type, item.amountCents, item.category, date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), item.note || ""].join("|");
}

function importTransactions(text) {
  const parsed = parseImportedTransactions(text);
  const keys = new Set(transactions.map(transactionMinuteKey));
  const fresh = parsed.filter((item) => {
    const key = transactionMinuteKey(item);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });

  if (!parsed.length) return { imported: 0, skipped: 0, error: "没有识别到可导入的账单，请确认粘贴了完整文字。" };
  if (!fresh.length) return { imported: 0, skipped: parsed.length, error: "这些账单已经存在，不需要重复导入。" };

  const previous = transactions;
  transactions = [...transactions, ...fresh];
  if (!saveTransactions()) {
    transactions = previous;
    return { imported: 0, skipped: 0, error: "导入失败，请检查 Safari 是否还有可用存储空间。" };
  }
  render();
  navigator.storage?.persist?.();
  return { imported: fresh.length, skipped: parsed.length - fresh.length, error: "" };
}

function monthTotals(items, now = new Date()) {
  return items.reduce(
    (totals, item) => {
      const date = new Date(item.createdAt);
      if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()) {
        totals[item.type] += item.amountCents;
      }
      return totals;
    },
    { income: 0, expense: 0 },
  );
}

function isSameDay(left, right) {
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();
}

function todayExpense(items, now = new Date()) {
  return items.reduce((total, item) => item.type === "expense" && isSameDay(new Date(item.createdAt), now) ? total + item.amountCents : total, 0);
}

// 汇总最近七个自然日，条形图始终从六天前画到今天。
function dailyExpenses(items, now = new Date()) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + index);
    return { date, amountCents: 0 };
  });
  const byDay = new Map(days.map((day) => [localDateKey(day.date), day]));
  for (const item of items) {
    if (item.type !== "expense") continue;
    const date = new Date(item.createdAt);
    if (date < days[0].date) continue;
    const day = byDay.get(localDateKey(date));
    if (day) day.amountCents += item.amountCents;
  }
  return days;
}

// 本月和上月按相同天数比较，已经结束的月份按整月比较。
function monthComparison(items, month, today = new Date()) {
  const year = month.getFullYear();
  const index = month.getMonth();
  const previous = new Date(year, index - 1, 1);
  const partial = year === today.getFullYear() && index === today.getMonth()
    && today.getDate() < new Date(year, index + 1, 0).getDate();
  const cutoff = partial ? today.getDate() : 31;
  const previousEnd = Math.min(cutoff, new Date(year, index, 0).getDate());
  const period = partial ? (previousEnd === 1 ? "1日" : `1日至${previousEnd}日`) : "全月";
  const previousLabel = `${previous.getFullYear()}年${previous.getMonth() + 1}月${period}`;
  const current = new Map();
  const baseline = new Map();
  const records = [];
  const previousRecords = [];
  let previousTotal = 0;
  items.forEach((item) => {
    const date = new Date(item.createdAt);
    if (item.type !== "expense" || date.getDate() > cutoff) return;
    const group = categoryGroup(item);
    if (date.getFullYear() === year && date.getMonth() === index) {
      current.set(group, (current.get(group) || 0) + item.amountCents);
      records.push(item);
    } else if (date.getFullYear() === previous.getFullYear() && date.getMonth() === previous.getMonth()) {
      baseline.set(group, (baseline.get(group) || 0) + item.amountCents);
      previousTotal += item.amountCents;
      previousRecords.push(item);
    }
  });
  // 上月有、这月没有的分类也能看到，才能看清少花在哪里。
  const categories = new Set([...current.keys(), ...baseline.keys()]);
  const entries = Array.from(categories, (name) => [name, current.get(name) || 0])
    .sort((a, b) => b[1] - a[1] || (baseline.get(b[0]) || 0) - (baseline.get(a[0]) || 0));
  return { entries, records, previousRecords, baseline, previousLabel, previousTotal, partial, cutoff };
}

function spendingChange(cents, previousCents) {
  const difference = cents - previousCents;
  if (difference === 0) return "持平";
  return `${difference > 0 ? "多花" : "少花"} ${formatMoney(Math.abs(difference))}`;
}

function appendBillLines(container, bills) {
  bills.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  for (const bill of bills) {
    const line = document.createElement("p");
    line.className = "chart-bill";
    const when = billTimeFormat.format(new Date(bill.createdAt));
    const note = document.createElement("span");
    const original = categoryGroup(bill) === bill.category ? "" : bill.category;
    note.textContent = [when, original, bill.note || "无备注"].filter(Boolean).join(" · ");
    const amount = document.createElement("strong");
    amount.textContent = formatMoney(bill.amountCents);
    line.append(note, amount);
    container.append(line);
  }
}

// 只累计所选年份的支出，以整数分求和。空月份保留为 0，图例始终按 1～12 月排列。
function monthlyExpenses(items, year) {
  const centsByMonth = Array(12).fill(0);
  for (const item of items) {
    const date = new Date(item.createdAt);
    if (item.type === "expense" && date.getFullYear() === year) {
      centsByMonth[date.getMonth()] += item.amountCents;
    }
  }
  return centsByMonth.map((cents, month) => [`${month + 1}月`, cents]);
}

function compactMoney(cents) {
  const amount = cents / 100;
  if (amount >= 10000) return `¥${(amount / 10000).toFixed(1)}万`;
  return amount ? `¥${amount.toLocaleString("zh-CN", { maximumFractionDigits: 1 })}` : "0";
}

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// 日历按本地日期累计支出，避免 UTC 日期偏移到前一天。
function dailyExpenseTotals(items, month) {
  const totals = new Map();
  items.forEach((item) => {
    const date = new Date(item.createdAt);
    if (item.type !== "expense" || date.getFullYear() !== month.getFullYear() || date.getMonth() !== month.getMonth()) return;
    totals.set(date.getDate(), (totals.get(date.getDate()) || 0) + item.amountCents);
  });
  return totals;
}

function filterTransactions(items, query, dateKey) {
  const keyword = query.trim().toLocaleLowerCase("zh-CN");
  return items
    .filter((item) => {
      if (keyword) return `${item.note || ""} ${item.category || ""}`.toLocaleLowerCase("zh-CN").includes(keyword)
        || categoryGroup(item)?.includes(keyword);
      return !dateKey || localDateKey(new Date(item.createdAt)) === dateKey;
    })
    .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
}

function renderCalendar() {
  const label = document.querySelector("#calendar-month-label");
  const hint = document.querySelector("#calendar-hint");
  const totals = dailyExpenseTotals(transactions, calendarMonth);
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  label.textContent = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long" }).format(calendarMonth);
  monthCalendar.replaceChildren();

  const leadingDays = (new Date(year, month, 1).getDay() + 6) % 7;
  for (let index = 0; index < leadingDays; index += 1) {
    const spacer = document.createElement("span");
    spacer.className = "month-day-spacer";
    spacer.setAttribute("aria-hidden", "true");
    monthCalendar.append(spacer);
  }

  const dayCount = new Date(year, month + 1, 0).getDate();
  const today = new Date();
  for (let day = 1; day <= dayCount; day += 1) {
    const date = new Date(year, month, day);
    const key = localDateKey(date);
    const amountCents = totals.get(day) || 0;
    const button = document.createElement("button");
    button.className = "month-day";
    button.type = "button";
    button.dataset.date = key;
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-label", `${month + 1}月${day}日支出${formatMoney(amountCents)}`);
    button.setAttribute("aria-pressed", String(selectedDateKey === key));
    if (isSameDay(date, today)) {
      button.classList.add("is-today");
      button.setAttribute("aria-current", "date");
    }
    if (selectedDateKey === key) button.classList.add("is-selected");

    const number = document.createElement("span");
    number.className = "month-day-number";
    number.textContent = String(day);
    const amount = document.createElement("span");
    amount.className = "month-day-expense";
    amount.textContent = amountCents ? compactMoney(amountCents) : "¥0";
    button.append(number, amount);
    monthCalendar.append(button);
  }

  if (selectedDateKey) {
    const [, selectedMonth, selectedDay] = selectedDateKey.split("-").map(Number);
    const amountCents = totals.get(selectedDay) || 0;
    hint.textContent = `${selectedMonth}月${selectedDay}日支出 ${formatMoney(amountCents)} · 再点可查看明细`;
  } else {
    hint.textContent = "点日期查看当天消费明细";
  }
  clearDateFilter.hidden = !selectedDateKey;
}

// 使用日期筛选后的本地账单，收入仍在完整列表中显示。
function showDayExpenses(dayBills) {
  const [year, month, day] = selectedDateKey.split("-").map(Number);
  const expenses = dayBills.filter((item) => item.type === "expense");
  const total = expenses.reduce((sum, item) => sum + item.amountCents, 0);
  document.querySelector("#day-title").textContent = `${year}年${month}月${day}日`;
  document.querySelector("#day-count").textContent = `当天支出 · ${expenses.length} 笔`;
  document.querySelector("#day-total").textContent = formatMoney(total);
  const items = document.querySelector("#day-items");
  items.replaceChildren();
  if (!expenses.length) items.textContent = "这一天没有支出记录";
  for (const item of expenses) {
    const row = document.createElement("article");
    row.className = "transaction-item";
    const copy = document.createElement("div");
    copy.className = "transaction-copy";
    const title = document.createElement("strong");
    title.textContent = item.note || item.category;
    const meta = document.createElement("span");
    const time = new Date(item.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
    meta.textContent = item.note ? `${time} · ${item.category}` : time;
    const amount = document.createElement("strong");
    amount.className = "transaction-amount expense";
    amount.textContent = formatMoney(item.amountCents);
    copy.append(title, meta);
    row.append(copy, amount);
    items.append(row);
  }
  daySheet.showModal();
  items.scrollTop = 0;
}

function changeCalendarMonth(offset) {
  calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + offset, 1);
  const hadFilter = selectedDateKey || searchInput.value;
  selectedDateKey = "";
  searchInput.value = "";
  renderCalendar();
  renderSpendingChart();
  if (hadFilter) renderTransactions();
}

function selectedType() {
  return form.elements.type.value;
}

function renderCategories() {
  categoryGrid.replaceChildren();
  CATEGORIES[selectedType()].forEach((category, index) => {
    const label = document.createElement("label");
    label.className = "category-option";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "category";
    input.value = category;
    input.checked = index === 0;
    const text = document.createElement("span");
    text.textContent = category;
    label.append(input, text);
    categoryGrid.append(label);
  });
}

function renderSummary() {
  const totals = monthTotals(transactions);
  document.querySelector("#today-expense").textContent = formatMoney(todayExpense(transactions));
  document.querySelector("#month-income").textContent = formatMoney(totals.income);
  document.querySelector("#month-expense").textContent = formatMoney(totals.expense);
  document.querySelector("#month-balance").textContent = formatMoney(totals.income - totals.expense);
}

function renderDailyChart() {
  const container = document.querySelector("#daily-bars");
  const days = dailyExpenses(transactions);
  const maximum = Math.max(...days.map((day) => day.amountCents), 1);
  container.replaceChildren();

  days.forEach((day, index) => {
    const column = document.createElement("div");
    column.className = "bar-column";
    const amount = document.createElement("span");
    amount.className = "bar-amount";
    amount.textContent = compactMoney(day.amountCents);
    const track = document.createElement("div");
    track.className = "bar-track";
    const bar = document.createElement("span");
    bar.className = `bar-fill${day.amountCents ? "" : " is-zero"}`;
    bar.style.height = `${Math.max((day.amountCents / maximum) * 100, 3)}%`;
    track.append(bar);
    const label = document.createElement("span");
    label.className = "bar-label";
    label.textContent = index === 6 ? "今天" : `${day.date.getMonth() + 1}/${day.date.getDate()}`;
    column.setAttribute("aria-label", `${label.textContent}支出${formatMoney(day.amountCents)}`);
    column.append(amount, track, label);
    container.append(column);
  });
}

function renderSpendingChart() {
  const pie = document.querySelector("#category-pie");
  const legend = document.querySelector("#category-legend");
  const empty = document.querySelector("#pie-empty");
  const annual = yearView.checked;
  const year = calendarMonth.getFullYear();
  const period = annual ? `${year}年` : `${year}年${calendarMonth.getMonth() + 1}月`;
  const comparison = annual ? null : monthComparison(transactions, calendarMonth);
  const entries = annual ? monthlyExpenses(transactions, year) : comparison.entries;
  const total = entries.reduce((sum, [, cents]) => sum + cents, 0);
  document.querySelector("#chart-period").textContent = period;
  document.querySelector("#chart-prev").setAttribute("aria-label", annual ? "上一年" : "上个月");
  document.querySelector("#chart-next").setAttribute("aria-label", annual ? "下一年" : "下个月");
  const caption = annual ? "全年支出" : comparison.partial ? `截至${comparison.cutoff}日` : "当月支出";
  document.querySelector("#pie-caption").textContent = caption;
  document.querySelector("#pie-total").textContent = formatMoney(total);
  legend.replaceChildren();
  legend.classList.toggle("category-details", !annual);
  const title = document.querySelector("#comparison-title");
  const base = document.querySelector("#comparison-base");
  if (annual) {
    title.textContent = "各月支出占比";
    base.textContent = "点月份查看分类与账单。";
  } else {
    title.textContent = "分类支出与上月对比";
    if (total && comparison.previousTotal) title.textContent = `较上期${spendingChange(total, comparison.previousTotal)}`;
    base.textContent = comparison.previousTotal
      ? `对比 ${comparison.previousLabel}，已记支出 ${formatMoney(comparison.previousTotal)}。点分类查看明细。`
      : `${comparison.previousLabel}没有支出记录。点分类查看明细。`;
  }
  empty.textContent = `${period}没有支出记录。`;
  empty.hidden = total > 0;

  let start = 0;
  const segments = [];
  entries.forEach(([name, cents], index) => {
    const fraction = total ? cents / total : 0;
    const end = start + fraction * 100;
    const sliceColor = annual ? MONTH_COLORS[index] : CATEGORY_COLORS[name] || CATEGORY_COLORS.其他;
    const color = cents ? sliceColor : "#ded8e7";
    if (cents) {
      // 在扇区之间留一条细白线，小额支出也保留至少九成的色块。
      const gap = cents === total ? 0 : Math.min(.45, (end - start) / 10);
      segments.push(`${color} ${start}% ${end - gap}%, white ${end - gap}% ${end}%`);
    }
    start = end;

    const item = document.createElement(annual ? "button" : "summary");
    item.className = "legend-item";
    const label = document.createElement("span");
    const dot = document.createElement("i");
    dot.style.background = color;
    label.append(dot, document.createTextNode(name));
    const value = document.createElement("strong");
    value.className = "legend-value";
    const share = fraction > 0 && fraction < 0.001 ? "<0.1%" : fraction.toLocaleString("zh-CN", { style: "percent", maximumFractionDigits: 1 });
    value.textContent = `${formatMoney(cents)} · ${share}`;
    item.append(label, value);
    if (annual) {
      item.type = "button";
      item.addEventListener("click", () => {
        document.querySelector("#category-view").checked = true;
        changeCalendarMonth(index - calendarMonth.getMonth());
      });
      legend.append(item);
    } else {
      const details = document.createElement("details");
      const bills = comparison.records.filter((bill) => categoryGroup(bill) === name);
      const reference = document.createElement("small");
      const previous = comparison.baseline.get(name) || 0;
      reference.textContent = comparison.previousTotal
        ? `上期 ${formatMoney(previous)} · ${spendingChange(cents, previous)}`
        : "上期暂无支出记录";
      const count = document.createElement("small");
      count.textContent = `${bills.length} 笔明细`;
      item.append(reference, count);
      details.append(item);
      details.addEventListener("toggle", () => {
        appendBillLines(details, bills);
        if (!bills.length) {
          const message = document.createElement("p");
          message.className = "chart-bill";
          message.textContent = "这个月没有该分类的支出记录。";
          details.append(message);
        }
        if (previous) {
          const history = document.createElement("details");
          history.className = "prior-bills";
          const historyTitle = document.createElement("summary");
          const priorBills = comparison.previousRecords.filter((bill) => categoryGroup(bill) === name);
          historyTitle.textContent = `查看上期 ${priorBills.length} 笔 · ${formatMoney(previous)}`;
          history.append(historyTitle);
          history.addEventListener("toggle", () => appendBillLines(history, priorBills), { once: true });
          details.append(history);
        }
      }, { once: true });
      legend.append(details);
    }
  });

  pie.style.background = total ? `conic-gradient(${segments.join(", ")})` : "#eee8f7";
  pie.setAttribute("aria-label", `${period}共支出${formatMoney(total)}，各项金额与占比见图例。`);
}

// 笔数、搜索和汇总使用全部记录，只有屏幕上的明细分批创建。
const moreBills = document.querySelector("#more-bills");
let matchingBills = [];
function appendBills() {
  const start = list.childElementCount;
  const rows = document.createDocumentFragment();
  for (const item of matchingBills.slice(start, start + 30)) {
    const row = document.createElement("article");
    row.className = "transaction-item";

    const mark = document.createElement("span");
    mark.className = "category-mark";
    mark.textContent = item.category.slice(0, 2);

    const copy = document.createElement("div");
    copy.className = "transaction-copy";
    const title = document.createElement("strong");
    title.textContent = item.category;
    const meta = document.createElement("span");
    const time = billTimeFormat.format(new Date(item.createdAt));
    meta.textContent = item.note ? `${time} · ${item.note}` : time;
    copy.append(title, meta);

    const amount = document.createElement("strong");
    amount.className = `transaction-amount ${item.type}`;
    const money = formatMoney(item.amountCents);
    amount.textContent = `${item.type === "income" ? "+" : "−"}${money}`;

    const remove = document.createElement("button");
    remove.className = "delete-button";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `删除${item.category}${money}`);
    remove.addEventListener("click", () => deleteTransaction(item.id, row));

    row.append(mark, copy, amount, remove);
    rows.append(row);
  }
  list.append(rows);
  moreBills.hidden = list.childElementCount >= matchingBills.length;
}

moreBills.addEventListener("click", appendBills);
new IntersectionObserver(([entry]) => {
  if (entry.isIntersecting && !moreBills.hidden) appendBills();
}, { root: statsPage, rootMargin: "0px 0px 500px" }).observe(moreBills);

function renderTransactions(removedRow) {
  const query = searchInput.value.trim();
  matchingBills = filterTransactions(transactions, query, selectedDateKey);
  // 删除时保留已经加载的其他行，避免长列表回跳。
  if (removedRow) removedRow.remove();
  else list.replaceChildren();
  if (!list.childElementCount) appendBills();
  document.querySelector("#record-count").textContent = `${matchingBills.length} 笔`;
  emptyState.hidden = matchingBills.length > 0;
  emptyState.textContent = transactions.length === 0
    ? "还没有账单，先记下第一笔吧。"
    : query
      ? "没有找到匹配的账单。"
      : selectedDateKey
        ? "这一天没有账单。"
        : "没有账单。";
  document.querySelector("#record-filter-hint").textContent = query
    ? `在全部账单中搜索“${query}”`
    : selectedDateKey
      ? "只显示所选日期的账单"
      : "";
  clearDateFilter.hidden = !selectedDateKey;
}

// 数据变化时更新两页，翻页时复用已经排版的图表和列表。
function render(removedRow) {
  renderSummary();
  renderCalendar();
  renderDailyChart();
  renderSpendingChart();
  renderTransactions(removedRow);
}

// 顶部按钮、手势和浏览器前进后退共用同一个切页入口。
function showPage(event) {
  const stats = location.hash === "#stats" || location.hash === "#spending";
  if (event) pages.classList.add("ready");
  pages.classList.toggle("show-stats", stats);
  entryPage.inert = stats;
  statsPage.inert = !stats;
  resetSwipe();
  for (const link of document.querySelectorAll(".topbar nav a")) {
    if (link.hash === (stats ? "#stats" : "#home")) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const activePage = stats ? statsPage : entryPage;
  activePage.scrollTop = location.hash === "#spending" ? document.querySelector("#spending").offsetTop : 0;
}

// 从内容区开始的单指横滑才翻页，两侧边缘留给 iPhone 的系统手势。
let swipe = null;
// Safari 的双指手势会和翻页竞争，打断手势时也要清除页面的横向位移。
document.addEventListener("gesturestart", (event) => {
  resetSwipe();
  event.preventDefault();
}, { passive: false });
window.addEventListener("pagehide", resetSwipe);
pages.addEventListener("touchstart", (event) => {
  resetSwipe();
  if (event.touches.length !== 1 || daySheet.open) return;
  if (event.target.closest("input, textarea, .amount-input, .note-field, nav")) return;
  const { clientX: x, clientY: y } = event.touches[0];
  if (x < 24 || x > window.innerWidth - 24) return;
  swipe = { x, y, stats: entryPage.inert, width: pages.clientWidth, frame: 0 };
}, { passive: true });

function resetSwipe() {
  if (!swipe) return;
  cancelAnimationFrame(swipe.frame);
  pages.classList.remove("dragging");
  pages.style.transform = "";
  swipe = null;
}

pages.addEventListener("touchmove", (event) => {
  if (!swipe) return;
  if (event.touches.length !== 1) return resetSwipe();
  const dx = event.touches[0].clientX - swipe.x;
  const dy = event.touches[0].clientY - swipe.y;
  // 起手方向决定本次手势是否翻页，纵向滚动中途偏移也不会误切页。
  if (!swipe.horizontal) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.6) return resetSwipe();
    swipe.horizontal = true;
    (swipe.stats ? entryPage : statsPage).scrollTop = 0;
    if (!reducedMotion.matches) pages.classList.add("ready", "dragging");
  }
  if (reducedMotion.matches) return;
  swipe.offset = Math.max(-swipe.width, Math.min(0, dx - (swipe.stats ? swipe.width : 0)));
  if (!swipe.frame) {
    swipe.frame = requestAnimationFrame(() => {
      pages.style.transform = `translate3d(${swipe.offset}px, 0, 0)`;
      swipe.frame = 0;
    });
  }
}, { passive: true });

pages.addEventListener("touchcancel", resetSwipe);
pages.addEventListener("touchend", (event) => {
  if (!swipe) return;
  const { stats, x, y } = swipe;
  const dx = event.changedTouches[0].clientX - x;
  const dy = event.changedTouches[0].clientY - y;
  const distance = stats ? dx : -dx;
  if (!daySheet.open && distance >= 55 && distance > Math.abs(dy) * 1.6) {
    if (event.cancelable) event.preventDefault();
    location.hash = stats ? "#home" : "#stats";
  } else {
    resetSwipe();
  }
});

function addTransaction({ type, amountCents, category, note = "" }) {
  const item = {
    id: crypto.randomUUID(),
    type,
    amountCents,
    category,
    note: note.trim().slice(0, 60),
    createdAt: new Date().toISOString(),
  };
  transactions.push(item);
  if (!saveTransactions()) {
    transactions.pop();
    return null;
  }
  selectedDateKey = "";
  searchInput.value = "";
  render();
  return item;
}

function deleteTransaction(id, row) {
  const item = transactions.find((transaction) => transaction.id === id);
  if (!item || !confirm(`删除这笔${item.type === "income" ? "收入" : "支出"}吗？`)) return;
  const previous = transactions;
  transactions = transactions.filter((transaction) => transaction.id !== id);
  if (!saveTransactions()) {
    transactions = previous;
    return;
  }
  render(row);
}

form.addEventListener("change", (event) => {
  if (event.target.name === "type") renderCategories();
});

// 手机软键盘缩小可视区域时，只上移被遮住的部分，保持正在输入的字段可见。
window.visualViewport?.addEventListener("resize", () => {
  const field = document.activeElement;
  if (field !== amountInput && field !== noteInput) return;
  const viewport = window.visualViewport;
  const covered = form.getBoundingClientRect().bottom + 10 - viewport.offsetTop - viewport.height;
  const available = field.getBoundingClientRect().top - document.querySelector(".topbar").getBoundingClientRect().bottom - 8;
  if (covered > 0 && available > 0) entryPage.scrollTop += Math.min(covered, available);
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const amountCents = parseAmount(amountInput.value);
  if (!amountCents) {
    amountError.textContent = "请输入大于 0、最多两位小数的金额。";
    amountInput.focus();
    return;
  }

  amountError.textContent = "";
  const saved = addTransaction({
    type: selectedType(),
    amountCents,
    category: form.elements.category.value,
    note: noteInput.value,
  });
  if (!saved) return;
  amountInput.value = "";
  noteInput.value = "";
  document.activeElement?.blur();
  entryPage.scrollTop = 0;
  const saveButton = form.querySelector(".save-button");
  saveButton.textContent = "已记下 ✓";
  clearTimeout(saveMessageTimer);
  saveMessageTimer = setTimeout(() => { saveButton.textContent = "记下这笔"; }, 1200);
  navigator.storage?.persist?.();
});

importButton.addEventListener("click", () => {
  const result = importTransactions(importText.value);
  importStatus.textContent = result.error || `已导入 ${result.imported} 笔${result.skipped ? `，跳过 ${result.skipped} 笔重复账单` : ""}。`;
  if (!result.error) importText.value = "";
});

document.querySelector("#previous-month").addEventListener("click", () => changeCalendarMonth(-1));
document.querySelector("#next-month").addEventListener("click", () => changeCalendarMonth(1));
document.querySelector("#chart-modes").addEventListener("change", renderSpendingChart);
document.querySelector("#chart-prev").addEventListener("click", () => changeCalendarMonth(yearView.checked ? -12 : -1));
document.querySelector("#chart-next").addEventListener("click", () => changeCalendarMonth(yearView.checked ? 12 : 1));
monthCalendar.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-date]");
  if (!button) return;
  selectedDateKey = button.dataset.date;
  searchInput.value = "";
  renderCalendar();
  renderTransactions();
  showDayExpenses(matchingBills);
});
daySheet.addEventListener("click", (event) => {
  if (event.target === daySheet) daySheet.close();
});
searchInput.addEventListener("input", () => renderTransactions());
clearDateFilter.addEventListener("click", () => {
  selectedDateKey = "";
  renderCalendar();
  renderTransactions();
});

// 支持 WebMCP 的浏览器可以让 AI 调用同一套记账逻辑；普通浏览器会直接跳过。
function registerWebMCP() {
  if (!document.modelContext?.registerTool) return;
  document.modelContext.registerTool({
    name: "add_transaction",
    title: "记一笔",
    description: "在小账本中新增一笔收入或支出。",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["income", "expense"] },
        amount: { type: "number", exclusiveMinimum: 0 },
        category: { type: "string" },
        note: { type: "string" },
      },
      required: ["type", "amount", "category"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, untrustedContentHint: false },
    execute(input) {
      const amountCents = parseAmount(String(input.amount));
      const category = categoryGroup(input);
      if (!amountCents || !CATEGORIES[input.type]?.includes(category)) throw new Error("账单内容不正确");
      const item = addTransaction({ ...input, category, amountCents });
      if (!item) throw new Error("账单保存失败");
      return { id: item.id, saved: true };
    },
  });
}

// 最小自检：金额换算和本月统计出错时会在控制台直接报错。
console.assert(parseAmount("12.34") === 1234 && parseAmount("0") === null, "金额换算自检失败");
const selfCheck = monthTotals([
  { type: "income", amountCents: 1000, createdAt: new Date(2026, 8, 1).toISOString() },
  { type: "expense", amountCents: 350, createdAt: new Date(2026, 8, 2).toISOString() },
], new Date(2026, 8, 14));
console.assert(selfCheck.income === 1000 && selfCheck.expense === 350, "月度统计自检失败");
const chartCheck = [
  { type: "expense", category: "餐饮", amountCents: 300, createdAt: new Date(2026, 8, 14, 8).toISOString() },
  { type: "expense", category: "工作", amountCents: 200, createdAt: new Date(2026, 8, 14, 9).toISOString() },
];
console.assert(todayExpense(chartCheck, new Date(2026, 8, 14, 12)) === 500, "今日统计自检失败");
console.assert(dailyExpenses(chartCheck, new Date(2026, 8, 14, 12)).at(-1).amountCents === 500, "每日统计自检失败");
const compareCheck = monthComparison([...chartCheck,
  { type: "expense", category: "居住", amountCents: 99, createdAt: new Date(2026, 7, 14) },
  { type: "expense", category: "居住", amountCents: 100, createdAt: new Date(2026, 7, 15) },
], new Date(2026, 8, 1), new Date(2026, 8, 14));
console.assert(compareCheck.entries[0][1] === 300 && compareCheck.records.length === 2 && compareCheck.previousTotal === 99 && compareCheck.entries.some(([name, cents]) => name === "生活" && cents === 0), "同期分类对比自检失败");
console.assert(dailyExpenseTotals(chartCheck, new Date(2026, 8, 1)).get(14) === 500, "月历每日支出自检失败");
const annualCheck = monthlyExpenses([...chartCheck,
  { type: "income", amountCents: 1000, createdAt: new Date(2026, 8, 1) },
  { type: "expense", amountCents: 999, createdAt: new Date(2025, 8, 1) },
  { type: "expense", amountCents: 123, createdAt: new Date(2026, 11, 31) },
], 2026);
console.assert(annualCheck.length === 12 && annualCheck[0][1] === 0 && annualCheck[8][1] === 500 && annualCheck[11][1] === 123, "各月支出自检失败");
const filterCheck = [
  { type: "expense", amountCents: 300, category: "工作", note: "机油", createdAt: new Date(2026, 8, 12).toISOString() },
  { type: "expense", amountCents: 200, category: "餐饮", note: "午餐", createdAt: new Date(2026, 8, 14).toISOString() },
];
console.assert(filterTransactions(filterCheck, "机油", localDateKey(new Date(2026, 8, 14))).length === 1, "备注搜索应查找全部日期");
console.assert(filterTransactions(filterCheck, "", localDateKey(new Date(2026, 8, 14))).length === 1, "日期筛选自检失败");
const importCheck = parseImportedTransactions("餐饮\n餐饮\n9/20 17:59 · 晚餐\n−¥12.34\n×\n工资\n工资\n9/20 18:00\n+¥100.00\n×", new Date(2026, 8, 20, 20));
console.assert(importCheck.length === 2 && importCheck[0].amountCents === 1234 && importCheck[1].type === "income", "旧账单导入自检失败");

let saveMessageTimer;
history.scrollRestoration = "manual";
window.addEventListener("hashchange", showPage);
document.querySelector(".topbar nav").addEventListener("click", (event) => {
  if (event.target.closest("a[aria-current]")) (entryPage.inert ? statsPage : entryPage).scrollTop = 0;
});
renderCategories();
render();
showPage();
registerWebMCP();

// 从主屏幕恢复时检查更新，等用户确认后刷新，避免打断正在填写的账单。
if ("serviceWorker" in navigator) {
  const updateButton = document.querySelector("#update-app");
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type === "ledger-version" && event.data.version !== appVersion) {
      updateButton.hidden = false;
    }
  });
  updateButton.addEventListener("click", () => {
    if ((amountInput.value || noteInput.value || importText.value) && !confirm("更新会清空尚未提交的内容，继续吗？")) return;
    location.reload();
  });
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then((registration) => {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && navigator.onLine) registration.update().catch(() => {});
    });
  }).catch(() => {});
}
