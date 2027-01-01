"""Check instruction entrypoints and, in CI, the scope of a design PR."""

import argparse
from pathlib import Path
import re
import subprocess


ROOT = Path(__file__).resolve().parents[1]
ENTRYPOINTS = {
    "AGENTS.md": "design-docs/workflow.md",
    "CLAUDE.md": "@AGENTS.md",
    ".github/copilot-instructions.md": "../design-docs/workflow.md",
    ".github/instructions/design.instructions.md": "../../design-docs/README.md",
    "design-docs/README.md": "workflow.md",
    "design-docs/workflow.md": "README.md",
}
FEATURE_SECTIONS = {
    "spec.md": ("目的と範囲", "合意事項", "要求と受け入れ条件", "リスクと未決事項"),
    "basic-design.md": ("構成と責務", "主なフローと契約"),
    "detailed-design.md": ("データと処理", "例外と検証"),
    "tasks.md": ("実装と検証の順序",),
}
SHARED_SECTIONS = (
    (r"design-docs/milestones/M[0-9]{3,}-[a-z0-9]+(?:-[a-z0-9]+)*\.md",
     ("到達目標", "対象と依存関係", "完了条件")),
    (r"design-docs/adr/[0-9]{4,}-[a-z0-9]+(?:-[a-z0-9]+)*\.md",
     ("状態", "背景と選択肢", "決定", "影響")),
)


def check_entrypoints():
    errors = []
    for filename, reference in ENTRYPOINTS.items():
        path = ROOT / filename
        if not path.is_file() or reference not in path.read_text(encoding="utf-8"):
            errors.append(f"{filename} must reference {reference}")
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

    changed = subprocess.check_output(
        ["git", "diff", "--name-only", "--no-renames", "-z", f"{base_sha}...HEAD", "--"],
        cwd=ROOT,
        text=True,
        encoding="utf-8",
    )
    feature_directory = f"design-docs/features/{issue}"
    feature_documents = {
        f"{feature_directory}/{name}": sections for name, sections in FEATURE_SECTIONS.items()
    }
    documents = {
        f"{feature_directory}/{name}": FEATURE_SECTIONS[name] for name in ("spec.md", "tasks.md")
    }
    errors = []
    for filename in changed.split("\0")[:-1]:
        if filename in feature_documents:
            documents[filename] = feature_documents[filename]
            continue
        for pattern, headings in SHARED_SECTIONS:
            if re.fullmatch(pattern, filename):
                documents[filename] = headings
                break
        else:
            errors.append(f"Outside design PR scope for Issue #{issue}: {filename}")

    for filename, headings in documents.items():
        errors.extend(check_sections(filename, headings))
    return errors


def check_sections(filename, headings):
    path = ROOT / filename
    if not path.is_file():
        return [f"Missing design document: {filename}"]
    document = path.read_text(encoding="utf-8")
    parts = re.split(r"^##[ \t]+([^\n]+)\n", document, flags=re.MULTILINE)
    sections = dict(zip(map(str.strip, parts[1::2]), parts[2::2]))
    return [
        f"{filename}: add content under '## {heading}'"
        for heading in headings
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
