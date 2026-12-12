# Pulse — Expense & Study Streak Tracker

A local-first web app for logging daily expenses, managing category budgets, and tracking daily study & habit streaks with interactive charts and SQLite persistence.

## Features

- **Overview Dashboard**: KPI summary cards, 14-day spending trend bar chart, monthly category donut chart, quick habit check-ins, and recent expenses.
- **Expense Ledger & Budgets**: Log, edit, and delete daily expenses; filter by search query, category, and date range; create custom categories; monitor monthly category budgets; export transactions to CSV or full JSON backup.
- **Habits & Study Streaks**: Track daily study goals and habits, calculate current and longest streaks, toggle any day in the 7-day strip, and inspect a 12-week consistency heatmap and 14-day completion rate chart.
- **SQLite Persistence**: Powered by Python's built-in `sqlite3` (`tracker.db` created automatically on first run with optional sample data).

## Getting Started

Requires **Python 3.10+** (no external packages required).

```bash
python server.py
```

Then open [http://127.0.0.1:8765](http://127.0.0.1:8765) in your browser.

To run on a custom port:

```bash
PORT=9000 python server.py
```
