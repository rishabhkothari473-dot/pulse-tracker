# Pulse — Expenses, Habits & Screentime Tracker

A local-first web app for logging daily expenses, managing category budgets, tracking study & habit streaks, and monitoring daily screentime with interactive charts and SQLite persistence.

## Features

- **Overview Dashboard**: KPI cards for today's spend, monthly budget progress, active streaks, today's habits, and daily screentime; 14-day spending trend bar chart, monthly category donut chart, quick habit check-ins, and today's screentime breakdown.
- **Expense Ledger & Budgets**: Log, edit, and delete daily expenses; filter by search query, category, and date range; create custom categories; monitor monthly category budgets; export transactions to CSV or full JSON backup.
- **Habits & Study Streaks**: Track daily study goals and habits, calculate current and longest streaks, toggle any day in the 7-day strip, and inspect a 12-week consistency heatmap and 14-day completion rate chart.
- **Digital Wellbeing & Screentime**: Log app and device usage with quick duration presets (`+15m`, `+30m`, `+1h`, `+2h`), compare daily screentime against a configurable limit, track productive vs. leisure balance, filter logs, and export screentime CSVs.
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
