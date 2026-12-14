"""Migrations against a database that already has data (the empty-DB path is covered by every API test)."""
import sqlite3

from alembic import command
from alembic.config import Config

from app.config import BACKEND_DIR


def _cfg(db) -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db}")
    return cfg


def test_existing_results_become_public_showcase_cases(tmp_path):
    db = tmp_path / "t.db"
    cfg = _cfg(db)
    command.upgrade(cfg, "0003")

    c = sqlite3.connect(db)
    c.execute(
        "INSERT INTO users (id, username, password_hash, role, is_active, created_at)"
        " VALUES ('u1', 'alice', 'x', 'admin', 1, '2026-06-01 00:00:00.000000')"
    )
    c.execute(
        "INSERT INTO upload_assets (id, storage_key, original_name, mime_type, size_bytes, width, height,"
        " comfy_filename, created_at) VALUES ('up', 'k', 'n.png', 'image/png', 1, 64, 64, 'f', '2026-01-01')"
    )

    def task(tid, status, user, created, completed=None, image=True):
        c.execute(
            "INSERT INTO generation_tasks (id, user_id, upload_id, source_id, prompt, negative_prompt, model,"
            " generation_params, status, progress, created_at, completed_at)"
            " VALUES (?, ?, 'up', 'up', 'p', '', 'm', '{}', ?, 1, ?, ?)",
            (tid, user, status, created, completed),
        )
        if image:
            c.execute(
                "INSERT INTO image_assets (id, task_id, storage_key, thumbnail_key, width, height, size_bytes,"
                " format, created_at) VALUES (?, ?, ?, ?, 64, 64, 1, 'png', ?)",
                (f"img-{tid}", tid, f"i/{tid}", f"t/{tid}", created),
            )

    task("old_unowned", "succeeded", None, "2026-01-02 00:00:00.000000", "2026-01-02 00:05:00.000000")
    task("old_claimed", "succeeded", "u1", "2026-02-01 00:00:00.000000")  # claimed by the first user, made before they signed up
    task("old_failed", "failed", None, "2026-01-03 00:00:00.000000", image=False)
    task("old_no_image", "succeeded", None, "2026-01-04 00:00:00.000000", image=False)
    task("new_by_user", "succeeded", "u1", "2026-07-01 00:00:00.000000")  # made after accounts existed: stays private
    c.commit()
    c.close()

    command.upgrade(cfg, "head")

    c = sqlite3.connect(db)
    rows = {r[0]: r[1:] for r in c.execute("SELECT id, is_public, published_at FROM generation_tasks")}
    assert rows["old_unowned"] == (1, "2026-01-02 00:05:00.000000")  # shown at its completion time
    assert rows["old_claimed"] == (1, "2026-02-01 00:00:00.000000")  # no completed_at: falls back to creation
    assert rows["old_failed"] == (0, None)
    assert rows["old_no_image"] == (0, None)
    assert rows["new_by_user"] == (0, None)

    command.downgrade(cfg, "0003")  # must not fail or un-publish anything
    assert sqlite3.connect(db).execute("SELECT count(*) FROM generation_tasks WHERE is_public = 1").fetchone()[0] == 2


def test_migration_is_a_no_op_on_a_fresh_database(tmp_path):
    db = tmp_path / "t.db"
    command.upgrade(_cfg(db), "head")
    assert sqlite3.connect(db).execute("SELECT count(*) FROM generation_tasks").fetchone()[0] == 0


def test_text_to_image_migration_keeps_rows_and_allows_null_inputs(tmp_path):
    db = tmp_path / "t.db"
    cfg = _cfg(db)
    command.upgrade(cfg, "0009")
    c = sqlite3.connect(db)
    c.execute(
        "INSERT INTO upload_assets (id, storage_key, original_name, mime_type, size_bytes, width, height,"
        " comfy_filename, created_at) VALUES ('up', 'k', 'n.png', 'image/png', 1, 64, 64, 'f', '2026-01-01')"
    )
    row = "INSERT INTO generation_tasks (id, upload_id, source_id, prompt, negative_prompt, model, generation_params," \
          " status, progress, created_at) VALUES (?, ?, ?, 'p', '', 'm', '{}', 'succeeded', 1, '2026-01-02')"
    c.execute(row, ("old", "up", "up"))
    c.commit()
    c.close()

    command.upgrade(cfg, "0010")
    c = sqlite3.connect(db)
    c.execute(row, ("t2i", None, None))  # no input image
    c.commit()
    assert c.execute("SELECT upload_id, source_id FROM generation_tasks WHERE id='old'").fetchone() == ("up", "up")
    c.close()

    command.downgrade(cfg, "0009")  # text-to-image rows cannot exist in the old schema
    c = sqlite3.connect(db)
    assert [r[0] for r in c.execute("SELECT id FROM generation_tasks")] == ["old"]
