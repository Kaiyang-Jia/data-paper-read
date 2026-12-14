"""Safe retention policy for update snapshots, stage backups, and FAISS vector indices."""
from __future__ import annotations

import os
import shutil
from pathlib import Path


def _dir_size(path: Path) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for name in files:
            try:
                total += (Path(root) / name).stat().st_size
            except OSError:
                pass
    return total


def _prune_files(files: list[Path], keep: int) -> tuple[int, int]:
    ordered = sorted(files, key=lambda p: (p.stat().st_mtime, p.name), reverse=True)
    deleted = 0
    freed = 0
    for old in ordered[max(0, keep):]:
        try:
            size = old.stat().st_size
            old.unlink()
            deleted += 1
            freed += size
        except OSError:
            pass
    return deleted, freed


def prune_update_artifacts(
    state_dir: Path,
    vector_dir: Path,
    keep_published: int = 7,
    keep_stage_backups: int = 3,
    keep_checkpoints: int = 3,
    keep_vectors: int = 5,
) -> dict[str, int]:
    """Prune redundant historical copies while strictly protecting active data and checkpoints."""
    deleted_files = 0
    deleted_dirs = 0
    freed_bytes = 0

    state_dir = Path(state_dir)
    vector_dir = Path(vector_dir)

    if state_dir.exists():
        # 1. Published full-catalog JSON backups
        pub_files = [p for p in state_dir.glob("published-*.json") if p.is_file() and not p.is_symlink()]
        df, fb = _prune_files(pub_files, keep_published)
        deleted_files += df
        freed_bytes += fb

        # 2. Historical release backup directories (never touch checkpoints/ or active run-* dirs)
        backup_dirs = [
            p for p in state_dir.iterdir()
            if p.is_dir() and not p.is_symlink()
            and (p.name.startswith("ui-release-backup-") or p.name.startswith("qa-upgrade-backup-") or p.name.startswith("step1-backup-"))
        ]
        ordered_backups = sorted(backup_dirs, key=lambda p: (p.stat().st_mtime, p.name), reverse=True)
        for old_dir in ordered_backups[max(0, keep_stage_backups):]:
            try:
                sz = _dir_size(old_dir)
                shutil.rmtree(old_dir)
                deleted_dirs += 1
                freed_bytes += sz
            except OSError:
                pass

        # 3. Pre-step full-snapshot copies inside checkpoints/
        # Strictly NEVER touch abstract_backfill*, chinese_cards*, or crossref_* JSONL files!
        ckpt_dir = state_dir / "checkpoints"
        if ckpt_dir.exists() and ckpt_dir.is_dir():
            for pattern in ("snapshot_before_*.json", "before_abstracts_*.json", "before_chinese_*.json"):
                step_files = [p for p in ckpt_dir.glob(pattern) if p.is_file() and not p.is_symlink()]
                df, fb = _prune_files(step_files, keep_checkpoints)
                deleted_files += df
                freed_bytes += fb

    if vector_dir.exists():
        # 4. Historical FAISS vector directories (protect current, current.next, and initial)
        protected: set[Path] = set()
        for link_name in ("current", "current.next"):
            link_path = vector_dir / link_name
            if link_path.exists() or link_path.is_symlink():
                try:
                    protected.add(link_path.resolve())
                except OSError:
                    pass
                if link_path.is_symlink():
                    raw_target = Path(os.readlink(link_path))
                    protected.add(raw_target if raw_target.is_absolute() else (vector_dir / raw_target).resolve())

        index_dirs = [
            p for p in vector_dir.iterdir()
            if p.is_dir() and not p.is_symlink() and p.name.startswith("index-")
        ]
        ordered_indices = sorted(index_dirs, key=lambda p: (p.stat().st_mtime, p.name), reverse=True)
        keep_set = set(ordered_indices[:max(0, keep_vectors)])
        for idx_dir in ordered_indices:
            resolved = idx_dir.resolve()
            if idx_dir in keep_set or idx_dir in protected or resolved in protected:
                continue
            try:
                sz = _dir_size(idx_dir)
                shutil.rmtree(idx_dir)
                deleted_dirs += 1
                freed_bytes += sz
            except OSError:
                pass

    return {
        "deletedFiles": deleted_files,
        "deletedDirs": deleted_dirs,
        "freedBytes": freed_bytes,
    }


if __name__ == "__main__":
    import json
    summary = prune_update_artifacts(
        Path("/var/lib/datapaper/update"),
        Path("/var/lib/datapaper/vector"),
    )
    summary["freedMB"] = round(summary["freedBytes"] / (1024 * 1024), 1)
    print(json.dumps(summary, ensure_ascii=False))
