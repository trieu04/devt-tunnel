---
name: release-notes
description: Write the optional release summary (.github/release-notes/v<version>.md) that the release workflow puts at the top of the GitHub release page. Use when the user is cutting a release, bumping the version in build/config.yml, or asks for release notes or a release summary.
---

# Release summary

The release workflow (`.github/workflows/release.yml`) writes the release page with `.github/scripts/release-notes.sh`: a "What's changed" section, the commits since the previous tag grouped by type, and a download table. When the tagged commit contains `.github/release-notes/v<version>.md`, its contents go at the top of "What's changed" and the commit list folds away below it. Without the file the release still works; the page just starts with the commit list.

The tag is created from the push to `main` that changes the version in `build/config.yml` (`tag-release.yml`), so the summary must be committed **before or with the version bump**, in the same push.

## Steps

1. **Version.** Read `info.version` from `build/config.yml`. If the user has not bumped it yet, use the version they name. The file is `.github/release-notes/v<version>.md`.
2. **Range.** The previous release is the newest `v*` tag that is not the new one: `git describe --tags --abbrev=0 --match 'v*' HEAD` (if that returns the new tag, use `HEAD^`). The range is `<previous>..HEAD`.
3. **Read what changed.**
   - `git log --no-merges --format='- %s%n%w(0,2,2)%b' <previous>..HEAD`
   - `git diff --stat <previous>..HEAD`
   - Open the diff of any commit whose message does not say what a user would notice.
4. **Write 2 to 5 Markdown bullets**, most important first:
   - Readers are people deciding whether to upgrade, not contributors.
   - Start each bullet with a short bold phrase, then one sentence in plain language. Name parts of the app the way a user sees them (Settings, the tunnel editor, quick launch, the `devt-tunnel` command), not by file or component.
   - Merge related commits into one bullet.
   - Leave out tests, CI, refactors and version bumps unless they change what users get. If nothing user-facing changed, write one bullet saying it is a maintenance release.
   - Only the bullets: no heading (the page already has "What's changed"), no introduction, no closing line.
5. **Save and show.** Write the file, show it to the user, and change it until they are happy.
6. **Commit** it with the version bump (`chore(release): bump version to <version>`) or just before it. Only commit or push when the user asks.

## If the tag already exists

The workflow reads the file from the tagged commit, so a summary added after the tag is not picked up. Still write and commit the file, then, only if the user asks, rewrite the release page:

1. Recreate the asset names and sizes without downloading anything: `gh release view <tag> --json assets -q '.assets[] | "\(.size) \(.name)"'`, then `truncate -s <size> <dir>/<name>` for each, in a scratch directory.
2. Save the current body (`gh release view <tag> --json body -q .body`) so it can be restored.
3. `.github/scripts/release-notes.sh <tag> <dir> .github/release-notes/<tag>.md > notes.md`, show the result, then `gh release edit <tag> --notes-file notes.md`.

## Example

```markdown
- **Clearer Settings:** the Settings page keeps its title, and Groups and Profiles now lead the navigation.
- **Icons on buttons:** text-only buttons now show an icon next to their label, so actions are easier to spot.
```
