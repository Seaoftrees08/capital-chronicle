"""Check instruction entrypoints and, in CI, the scope of a design PR."""

import argparse
from pathlib import Path
import re
import subprocess


ROOT = Path(__file__).resolve().parents[1]
ENTRYPOINTS = {
    "AGENTS.md": "documents/ai-development.md",
    "CLAUDE.md": "@AGENTS.md",
    ".github/copilot-instructions.md": "../AGENTS.md",
    ".github/instructions/design.instructions.md": "../../documents/ai-development.md#設計",
}
DESIGN_SECTIONS = (
    "目的と範囲",
    "合意事項",
    "設計",
    "受け入れ条件",
    "検証計画",
    "リスクと未決事項",
)


def check_entrypoints():
    errors = []
    for filename, reference in ENTRYPOINTS.items():
        path = ROOT / filename
        if not path.is_file() or reference not in path.read_text(encoding="utf-8"):
            errors.append(f"{filename} must reference {reference}")
    if not (ROOT / "documents/ai-development.md").is_file():
        errors.append("documents/ai-development.md is missing")
    return errors


def check_design_pr(base_ref, head_ref, base_sha):
    delivery = re.fullmatch(r"delivery/([1-9][0-9]*)", base_ref)
    if not delivery:
        return [f"Expected delivery/<issue>, found {base_ref}"]

    issue = delivery[1]
    if not re.fullmatch(rf"design/{issue}(?:-r[2-9]|-r[1-9][0-9]+)?", head_ref):
        return [f"Expected design/{issue} or a numbered revision, found {head_ref}"]
    if not re.fullmatch(r"[0-9a-f]{40}", base_sha):
        return ["Expected the full base commit SHA from the pull request event"]

    filename = f"design-doc/{issue}.md"
    changed = subprocess.check_output(
        ["git", "diff", "--name-only", "--no-renames", "-z", f"{base_sha}...HEAD", "--"],
        cwd=ROOT,
        text=True,
        encoding="utf-8",
    )
    if changed != f"{filename}\0" or not (ROOT / filename).is_file():
        return [f"A design PR must add or update only {filename}"]

    document = (ROOT / filename).read_text(encoding="utf-8")
    parts = re.split(r"^##[ \t]+([^\n]+)\n", document, flags=re.MULTILINE)
    sections = dict(zip(map(str.strip, parts[1::2]), parts[2::2]))
    return [
        f"{filename}: add content under '## {heading}'"
        for heading in DESIGN_SECTIONS
        if not sections.get(heading, "").strip()
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-ref", default="")
    parser.add_argument("--head-ref", default="")
    parser.add_argument("--base-sha", default="")
    args = parser.parse_args()

    errors = check_entrypoints()
    if args.base_ref.startswith("delivery/"):
        errors.extend(check_design_pr(args.base_ref, args.head_ref, args.base_sha))
    if errors:
        parser.exit(1, "\n".join(errors) + "\n")
    print("Repository checks passed.")


if __name__ == "__main__":
    main()
