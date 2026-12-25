from __future__ import annotations

import json
import os
import sqlite3
import sys
from datetime import date, datetime, timedelta
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DB_PATH = BASE_DIR / "tracker.db"

DEFAULT_CATEGORIES = [
    ("Food & Dining", "utensils", "#f97316", 400.0),
    ("Study & Books", "book-open", "#6366f1", 200.0),
    ("Transport", "car", "#06b6d4", 180.0),
    ("Bills & Tech", "zap", "#eab308", 250.0),
    ("Health & Fitness", "heart", "#10b981", 150.0),
    ("Shopping & Fun", "sparkles", "#ec4899", 220.0),
]

SCREENTIME_COLORS = {
    "Productive": "#10b981",
    "Learning": "#6366f1",
    "Entertainment": "#f59e0b",
    "Social": "#ec4899",
    "Communication": "#06b6d4",
}


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS categories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                icon TEXT NOT NULL DEFAULT 'tag',
                color TEXT NOT NULL DEFAULT '#6366f1',
                budget REAL NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS expenses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                amount REAL NOT NULL CHECK(amount >= 0),
                category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
                date TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS habits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'Study',
                color TEXT NOT NULL DEFAULT '#6366f1',
                goal_minutes INTEGER NOT NULL DEFAULT 30,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS habit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
                date TEXT NOT NULL,
                minutes INTEGER NOT NULL DEFAULT 0,
                completed INTEGER NOT NULL DEFAULT 1,
                UNIQUE(habit_id, date)
            );

            CREATE TABLE IF NOT EXISTS screentime_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                app_name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'Productive',
                minutes INTEGER NOT NULL CHECK(minutes > 0),
                date TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            """
        )

        seeded = conn.execute("SELECT value FROM settings WHERE key = 'seeded'").fetchone()
        if not seeded:
            seed_demo_data(conn)
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('seeded', '1')")
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('screentime_seeded', '1')")
        else:
            st_seeded = conn.execute("SELECT value FROM settings WHERE key = 'screentime_seeded'").fetchone()
            if not st_seeded:
                seed_demo_screentime(conn)
                conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES ('screentime_goal_minutes', '240')")
                conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('screentime_seeded', '1')")


def seed_demo_screentime(conn: sqlite3.Connection) -> None:
    conn.execute("DELETE FROM screentime_logs")
    today = date.today()
    sample_screentime = [
        ("VS Code / IDE", "Productive", 115, 0, "Backend & API coding"),
        ("Video Lectures", "Learning", 55, 0, "System design module"),
        ("YouTube", "Entertainment", 35, 0, "Tech talks & breaks"),
        ("VS Code / IDE", "Productive", 140, 1, "Feature sprint"),
        ("Docs & Research", "Learning", 45, 1, "SQLite & SVG docs"),
        ("Instagram", "Social", 30, 1, "Evening scroll"),
        ("Slack / Discord", "Communication", 25, 2, "Study group check-in"),
        ("VS Code / IDE", "Productive", 130, 2, "Testing & cleanup"),
        ("YouTube", "Entertainment", 50, 3, "Music & documentaries"),
        ("LeetCode / Practice", "Learning", 75, 3, "Graph problems"),
        ("VS Code / IDE", "Productive", 105, 4, "Weekend project"),
        ("Social Media", "Social", 40, 5, "Catch-up"),
        ("Online Course", "Learning", 90, 6, "Python deep dive"),
        ("Netflix / Shows", "Entertainment", 80, 7, "Movie night"),
        ("VS Code / IDE", "Productive", 125, 8, "Algorithm drills"),
        ("Docs & Articles", "Learning", 50, 9, "Engineering blogs"),
        ("Slack / Email", "Communication", 30, 10, "Messages & planning"),
        ("VS Code / IDE", "Productive", 110, 11, "UI polish"),
        ("YouTube", "Entertainment", 45, 12, "Evening unwind"),
        ("Study Notes / Notion", "Learning", 65, 13, "Weekly review"),
    ]
    for app_name, category, minutes, days_ago, notes in sample_screentime:
        d = (today - timedelta(days=days_ago)).isoformat()
        conn.execute(
            "INSERT INTO screentime_logs (app_name, category, minutes, date, notes) VALUES (?, ?, ?, ?, ?)",
            (app_name, category, minutes, d, notes),
        )


def seed_demo_data(conn: sqlite3.Connection) -> None:
    conn.execute("DELETE FROM habit_logs")
    conn.execute("DELETE FROM habits")
    conn.execute("DELETE FROM expenses")
    conn.execute("DELETE FROM categories")
    conn.execute("DELETE FROM screentime_logs")

    for name, icon, color, budget in DEFAULT_CATEGORIES:
        conn.execute(
            "INSERT INTO categories (name, icon, color, budget) VALUES (?, ?, ?, ?)",
            (name, icon, color, budget),
        )

    cat_map = {
        row["name"]: row["id"]
        for row in conn.execute("SELECT id, name FROM categories").fetchall()
    }

    today = date.today()
    sample_expenses = [
        ("Specialty Coffee & Bagel", 8.50, "Food & Dining", 0, "Morning study fuel"),
        ("Algorithms Textbook", 42.00, "Study & Books", 0, "Reference book"),
        ("Metro Weekly Pass", 24.00, "Transport", 1, "Commute pass"),
        ("Grocery Run", 58.40, "Food & Dining", 2, "Weekly essentials"),
        ("Cloud Hosting Plan", 18.00, "Bills & Tech", 3, "Monthly server"),
        ("Gym Membership", 39.00, "Health & Fitness", 4, "Monthly renewal"),
        ("Online Course Bundle", 29.99, "Study & Books", 5, "Python & SQL deep dive"),
        ("Ramen Dinner", 19.50, "Food & Dining", 6, "With friends"),
        ("Cinema Tickets", 26.00, "Shopping & Fun", 7, "Weekend movie"),
        ("Desk Lamp Bulb", 14.25, "Bills & Tech", 9, "Warm LED"),
        ("Rideshare Home", 16.80, "Transport", 10, "Late evening"),
        ("Fresh Market Produce", 34.60, "Food & Dining", 12, "Fruits & veggies"),
    ]
    for title, amount, cat_name, days_ago, notes in sample_expenses:
        d = (today - timedelta(days=days_ago)).isoformat()
        conn.execute(
            "INSERT INTO expenses (title, amount, category_id, date, notes) VALUES (?, ?, ?, ?, ?)",
            (title, amount, cat_map[cat_name], d, notes),
        )

    sample_habits = [
        ("Deep Study Session", "Study", "#6366f1", 60),
        ("Coding Practice", "Coding", "#10b981", 45),
        ("Read 20 Pages", "Reading", "#f59e0b", 25),
        ("Workout / Stretch", "Health", "#ec4899", 30),
    ]
    habit_ids: list[tuple[int, int]] = []
    for name, category, color, goal_minutes in sample_habits:
        cur = conn.execute(
            "INSERT INTO habits (name, category, color, goal_minutes) VALUES (?, ?, ?, ?)",
            (name, category, color, goal_minutes),
        )
        habit_ids.append((int(cur.lastrowid), goal_minutes))

    # Populate realistic recent streaks for the past 28 days
    patterns = [
        {0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 14, 15, 16, 18, 19, 21, 22, 24, 25, 27},
        {0, 1, 2, 3, 4, 6, 7, 8, 10, 11, 13, 14, 15, 17, 19, 20, 22, 23, 26},
        {1, 2, 3, 4, 5, 7, 8, 9, 11, 12, 14, 16, 18, 20, 21, 24},
        {0, 1, 3, 4, 5, 7, 9, 10, 12, 14, 15, 17, 19, 21, 23, 25, 27},
    ]
    for (hid, mins), pattern in zip(habit_ids, patterns):
        for days_ago in pattern:
            d = (today - timedelta(days=days_ago)).isoformat()
            conn.execute(
                "INSERT OR IGNORE INTO habit_logs (habit_id, date, minutes, completed) VALUES (?, ?, ?, 1)",
                (hid, d, mins),
            )

    seed_demo_screentime(conn)

    defaults = {
        "currency": "$",
        "monthly_budget": "1200",
        "screentime_goal_minutes": "240",
        "theme": "dark",
    }
    for k, v in defaults.items():
        conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, v))


def fetch_bootstrap(conn: sqlite3.Connection) -> dict[str, Any]:
    categories = [
        dict(r) for r in conn.execute("SELECT * FROM categories ORDER BY id ASC").fetchall()
    ]
    expenses = [
        dict(r)
        for r in conn.execute(
            """
            SELECT e.*, c.name AS category_name, c.color AS category_color, c.icon AS category_icon
            FROM expenses e
            LEFT JOIN categories c ON c.id = e.category_id
            ORDER BY e.date DESC, e.id DESC
            """
        ).fetchall()
    ]
    habits = [
        dict(r) for r in conn.execute("SELECT * FROM habits ORDER BY id ASC").fetchall()
    ]
    habit_logs = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM habit_logs WHERE completed = 1 ORDER BY date DESC"
        ).fetchall()
    ]
    screentime_logs = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM screentime_logs ORDER BY date DESC, id DESC"
        ).fetchall()
    ]
    settings = {
        row["key"]: row["value"]
        for row in conn.execute("SELECT key, value FROM settings").fetchall()
    }
    return {
        "categories": categories,
        "expenses": expenses,
        "habits": habits,
        "habit_logs": habit_logs,
        "screentime_logs": screentime_logs,
        "screentime_colors": SCREENTIME_COLORS,
        "settings": settings,
    }


def parse_screentime_payload(body: dict[str, Any]) -> tuple[str, str, int, str, str]:
    app_name = str(body.get("app_name", "")).strip()
    category = str(body.get("category", "Productive")).strip() or "Productive"
    minutes = int(body.get("minutes", 0))
    log_date = str(body.get("date") or date.today().isoformat())
    notes = str(body.get("notes", "")).strip()
    if not app_name or minutes <= 0:
        raise ValueError("Valid app name and positive minutes required")
    return app_name, category, minutes, log_date, notes


class TrackerHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(STATIC_DIR), **kwargs)

    def log_message(self, format: str, *args: Any) -> None:
        # Keep console output clean while preserving errors
        if args and str(args[1]).startswith(("4", "5")):
            super().log_message(format, *args)

    def _send_json(self, payload: Any, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw) if raw else {}

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/bootstrap":
            with get_conn() as conn:
                self._send_json(fetch_bootstrap(conn))
            return
        if parsed.path == "/api/export":
            with get_conn() as conn:
                data = fetch_bootstrap(conn)
                data["exported_at"] = datetime.now().isoformat()
                self._send_json(data)
            return
        if parsed.path == "/api/health":
            self._send_json({"ok": True, "db": str(DB_PATH)})
            return
        if parsed.path == "/":
            self.path = "/index.html"
        super().do_GET()

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        parts = [p for p in parsed.path.split("/") if p]
        try:
            body = self._read_json()
        except json.JSONDecodeError:
            self._send_json({"error": "Invalid JSON body"}, HTTPStatus.BAD_REQUEST)
            return

        try:
            with get_conn() as conn:
                if parsed.path == "/api/expenses":
                    title = str(body.get("title", "")).strip()
                    amount = float(body.get("amount", 0))
                    category_id = body.get("category_id")
                    exp_date = str(body.get("date") or date.today().isoformat())
                    notes = str(body.get("notes", "")).strip()
                    if not title or amount < 0:
                        self._send_json({"error": "Valid title and non-negative amount required"}, HTTPStatus.BAD_REQUEST)
                        return
                    cur = conn.execute(
                        "INSERT INTO expenses (title, amount, category_id, date, notes) VALUES (?, ?, ?, ?, ?)",
                        (title, amount, category_id, exp_date, notes),
                    )
                    self._send_json({"id": cur.lastrowid}, HTTPStatus.CREATED)
                    return

                if parsed.path == "/api/categories":
                    name = str(body.get("name", "")).strip()
                    icon = str(body.get("icon", "tag")).strip()
                    color = str(body.get("color", "#6366f1")).strip()
                    budget = float(body.get("budget", 0))
                    if not name:
                        self._send_json({"error": "Category name required"}, HTTPStatus.BAD_REQUEST)
                        return
                    cur = conn.execute(
                        "INSERT INTO categories (name, icon, color, budget) VALUES (?, ?, ?, ?)",
                        (name, icon, color, budget),
                    )
                    self._send_json({"id": cur.lastrowid}, HTTPStatus.CREATED)
                    return

                if parsed.path == "/api/habits":
                    name = str(body.get("name", "")).strip()
                    category = str(body.get("category", "Study")).strip()
                    color = str(body.get("color", "#6366f1")).strip()
                    goal_minutes = int(body.get("goal_minutes", 30))
                    if not name:
                        self._send_json({"error": "Habit name required"}, HTTPStatus.BAD_REQUEST)
                        return
                    cur = conn.execute(
                        "INSERT INTO habits (name, category, color, goal_minutes) VALUES (?, ?, ?, ?)",
                        (name, category, color, max(1, goal_minutes)),
                    )
                    self._send_json({"id": cur.lastrowid}, HTTPStatus.CREATED)
                    return

                if len(parts) == 4 and parts[:2] == ["api", "habits"] and parts[3] == "toggle":
                    habit_id = int(parts[2])
                    log_date = str(body.get("date") or date.today().isoformat())
                    existing = conn.execute(
                        "SELECT id FROM habit_logs WHERE habit_id = ? AND date = ?",
                        (habit_id, log_date),
                    ).fetchone()
                    if existing:
                        conn.execute("DELETE FROM habit_logs WHERE id = ?", (existing["id"],))
                        self._send_json({"completed": False, "date": log_date})
                    else:
                        habit = conn.execute("SELECT goal_minutes FROM habits WHERE id = ?", (habit_id,)).fetchone()
                        if not habit:
                            self._send_json({"error": "Habit not found"}, HTTPStatus.NOT_FOUND)
                            return
                        mins = int(body.get("minutes") or habit["goal_minutes"])
                        conn.execute(
                            "INSERT INTO habit_logs (habit_id, date, minutes, completed) VALUES (?, ?, ?, 1)",
                            (habit_id, log_date, mins),
                        )
                        self._send_json({"completed": True, "date": log_date, "minutes": mins})
                    return

                if parsed.path == "/api/screentime":
                    app_name, category, minutes, log_date, notes = parse_screentime_payload(body)
                    cur = conn.execute(
                        "INSERT INTO screentime_logs (app_name, category, minutes, date, notes) VALUES (?, ?, ?, ?, ?)",
                        (app_name, category, minutes, log_date, notes),
                    )
                    self._send_json({"id": cur.lastrowid}, HTTPStatus.CREATED)
                    return

                if parsed.path == "/api/reset":
                    mode = str(body.get("mode", "empty"))
                    if mode == "demo":
                        seed_demo_data(conn)
                    else:
                        conn.execute("DELETE FROM habit_logs")
                        conn.execute("DELETE FROM habits")
                        conn.execute("DELETE FROM expenses")
                        conn.execute("DELETE FROM categories")
                        conn.execute("DELETE FROM screentime_logs")
                        for name, icon, color, budget in DEFAULT_CATEGORIES:
                            conn.execute(
                                "INSERT INTO categories (name, icon, color, budget) VALUES (?, ?, ?, ?)",
                                (name, icon, color, budget),
                            )
                    self._send_json({"ok": True, "mode": mode})
                    return

                self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)
        except sqlite3.IntegrityError as exc:
            self._send_json({"error": str(exc)}, HTTPStatus.CONFLICT)
        except (ValueError, TypeError) as exc:
            self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        parts = [p for p in parsed.path.split("/") if p]
        try:
            body = self._read_json()
        except json.JSONDecodeError:
            self._send_json({"error": "Invalid JSON body"}, HTTPStatus.BAD_REQUEST)
            return

        with get_conn() as conn:
            if parsed.path == "/api/settings":
                for key in ("currency", "monthly_budget", "screentime_goal_minutes", "theme"):
                    if key in body:
                        conn.execute(
                            "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                            (key, str(body[key])),
                        )
                self._send_json({"ok": True})
                return

            if len(parts) == 3 and parts[:2] == ["api", "screentime"]:
                st_id = int(parts[2])
                try:
                    app_name, category, minutes, log_date, notes = parse_screentime_payload(body)
                except (ValueError, TypeError) as exc:
                    self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
                    return
                conn.execute(
                    "UPDATE screentime_logs SET app_name = ?, category = ?, minutes = ?, date = ?, notes = ? WHERE id = ?",
                    (app_name, category, minutes, log_date, notes, st_id),
                )
                self._send_json({"ok": True})
                return

            if len(parts) == 3 and parts[:2] == ["api", "expenses"]:
                exp_id = int(parts[2])
                title = str(body.get("title", "")).strip()
                amount = float(body.get("amount", 0))
                category_id = body.get("category_id")
                exp_date = str(body.get("date") or date.today().isoformat())
                notes = str(body.get("notes", "")).strip()
                if not title or amount < 0:
                    self._send_json({"error": "Valid title and amount required"}, HTTPStatus.BAD_REQUEST)
                    return
                conn.execute(
                    "UPDATE expenses SET title = ?, amount = ?, category_id = ?, date = ?, notes = ? WHERE id = ?",
                    (title, amount, category_id, exp_date, notes, exp_id),
                )
                self._send_json({"ok": True})
                return

            self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        parts = [p for p in parsed.path.split("/") if p]
        with get_conn() as conn:
            if len(parts) == 3 and parts[:2] == ["api", "expenses"]:
                conn.execute("DELETE FROM expenses WHERE id = ?", (int(parts[2]),))
                self._send_json({"ok": True})
                return
            if len(parts) == 3 and parts[:2] == ["api", "categories"]:
                conn.execute("DELETE FROM categories WHERE id = ?", (int(parts[2]),))
                self._send_json({"ok": True})
                return
            if len(parts) == 3 and parts[:2] == ["api", "habits"]:
                conn.execute("DELETE FROM habits WHERE id = ?", (int(parts[2]),))
                self._send_json({"ok": True})
                return
            if len(parts) == 3 and parts[:2] == ["api", "screentime"]:
                conn.execute("DELETE FROM screentime_logs WHERE id = ?", (int(parts[2]),))
                self._send_json({"ok": True})
                return
            self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)


def main() -> None:
    STATIC_DIR.mkdir(parents=True, exist_ok=True)
    init_db()
    port = int(os.environ.get("PORT", "8765"))
    server = ThreadingHTTPServer(("127.0.0.1", port), TrackerHandler)
    print(f"Pulse Tracker running at http://127.0.0.1:{port} (SQLite DB: {DB_PATH})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Pulse Tracker...", flush=True)
        server.server_close()


if __name__ == "__main__":
    sys.exit(main() or 0)
