"""Remove clean, managed local work whose matching PRs have merged."""

import argparse
import json
from pathlib import Path
import re
import subprocess
import sys


DELIVERY = re.compile(r"delivery/([1-9][0-9]*)")
DESIGN = re.compile(r"design/([1-9][0-9]*)(?:-r[2-9]|-r[1-9][0-9]+)?")
GITHUB_ORIGIN = re.compile(
    r"(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)"
    r"([\w-]+/[\w.-]+?)(?:\.git)?"
)
LOCAL_REFS = "refs/heads/"


def run(*command, cwd):
    result = subprocess.run(
        command, cwd=cwd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    return result.stdout.decode("utf-8")


def worktrees(root):
    output = run("git", "worktree", "list", "--porcelain", "-z", cwd=root)
    return [
        dict(field.partition(" ")[::2] for field in record.split("\0") if field)
        for record in output.strip("\0").split("\0\0")
    ]


def matching_prs(root, repository, branch):
    output = run(
        "gh", "pr", "list", "--repo", repository, "--head", branch, "--state", "all",
        "--limit", "100", "--json", "baseRefName,headRefName,headRefOid,headRepository,state",
        cwd=root,
    )
    return [
        pr for pr in json.loads(output)
        if pr["headRefName"] == branch
        and (pr["headRepository"] or {}).get("nameWithOwner", "").lower() == repository.lower()
    ]


def merged(prs, base, tip=None):
    return not any(pr["state"] == "OPEN" for pr in prs) and any(
        pr["state"] == "MERGED" and pr["baseRefName"] == base
        and (tip is None or pr["headRefOid"] == tip)
        for pr in prs
    )


def clean_branch(root, branch, tip, issue, dry_run):
    ref = LOCAL_REFS + branch
    checked_out = [tree for tree in worktrees(root) if tree.get("branch") == ref]
    expected_path = root / ".worktrees" / "delivery" / issue
    for tree in checked_out:
        path = Path(tree["worktree"]).resolve()
        current_dir = Path.cwd().resolve()
        if (
            path != expected_path or len(checked_out) != 1
            or "locked" in tree or "prunable" in tree or current_dir.is_relative_to(path)
            or tree["HEAD"] != tip
        ):
            print(f"Kept {branch}: worktree in use, locked, or outside the managed location.")
            return
        if run("git", "status", "--porcelain", "--untracked-files=all", "--ignored", cwd=path):
            print(f"Kept {branch}: worktree contains local files or changes.")
            return
        if not dry_run:
            run("git", "worktree", "remove", "--", str(path), cwd=root)

    if not dry_run and any(tree.get("branch") == ref for tree in worktrees(root)):
        print(f"Kept {branch}: branch is checked out.")
        return
    if not dry_run:
        # With a squash merge the PR head need not be an ancestor of main.
        # Compare the expected tip as part of the deletion.
        run("git", "update-ref", "--no-deref", "-d", ref, tip, cwd=root)
    print(f"{'Would remove' if dry_run else 'Removed'} {branch}.")


def cleanup(dry_run):
    root = Path.cwd().resolve()
    if root != Path(worktrees(root)[0]["worktree"]).resolve():
        raise ValueError("Run from the root of the main clone.")
    origin = GITHUB_ORIGIN.fullmatch(run("git", "remote", "get-url", "origin", cwd=root).strip())
    if not origin:
        raise ValueError("Expected origin to point to a GitHub repository.")
    repository = origin[1]
    branches = run(
        "git", "for-each-ref", "--format=%(refname:strip=2) %(objectname)", LOCAL_REFS, cwd=root,
    )
    deliveries = {}
    for line in branches.splitlines():
        branch, tip = line.split()
        match = DELIVERY.fullmatch(branch) or DESIGN.fullmatch(branch)
        if not match:
            continue
        issue = match[1]
        delivery = f"delivery/{issue}"
        if issue not in deliveries:
            deliveries[issue] = matching_prs(root, repository, delivery)
        delivery_prs = deliveries[issue]
        eligible = (
            merged(delivery_prs, "main", tip) if branch == delivery
            else merged(delivery_prs, "main")
            and merged(matching_prs(root, repository, branch), delivery, tip)
        )
        if eligible:
            try:
                clean_branch(root, branch, tip, issue, dry_run)
            except subprocess.CalledProcessError as error:
                print(f"Kept {branch}: {error.stderr.decode('utf-8', errors='replace').strip()}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="report without removing anything")
    args = parser.parse_args()
    try:
        cleanup(args.dry_run)
    except subprocess.CalledProcessError as error:
        print(f"Cleanup stopped: {error.stderr.decode('utf-8', errors='replace').strip()}", file=sys.stderr)
        return 1
    except (OSError, ValueError) as error:
        print(f"Cleanup stopped: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
