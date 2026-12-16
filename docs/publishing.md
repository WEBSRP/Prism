# Publish a checkout to GitHub

Run the commands from the repository root, alongside `extension/` and `scripts/`. Create an empty GitHub repository in the account you intend to use. Leave its automatic README and license options unchecked.

If the checkout has no Git history or repository metadata yet, initialize it once with `git init -b main`. Inspect any existing remotes with `git remote -v` before choosing a destination.

## Review the first commit

```sh
./scripts/build.sh
./scripts/test.sh
git status --short --untracked-files=all
git add .gitignore AGENTS.md CHANGELOG.md LICENSE PROJECT_STATUS.md README.md docs extension packaging scripts tests
git diff --cached --stat
git diff --cached --check
```

Review staged files before committing. Keep tokens, machine paths, agent activity, exported layouts, personal notes and private screenshots out of Git. The included preview uses demonstration data. Check third-party attribution and redistribution terms for bundled data, including the [quote collection](../extension/assets/quotes-source.txt). Ignore rules only affect untracked files.

## Push to your own empty repository

Replace OWNER and REPOSITORY with the intended destination. Skip the remote-add command if origin already points there.

```sh
git commit -m "Add Prism native desktop widgets for GNOME 48"
git remote add origin https://github.com/OWNER/REPOSITORY.git
git push -u origin main
```

For binary distribution, attach the tested ZIP and Debian package from `dist/` to a release. Avoid committing generated packages or an installed extension directory.

## Prepare an official GNOME Extensions submission

Build the review candidate from the same checkout as the GitHub release.

```sh
./scripts/build.sh --gnome-review
```

The resulting `dist/prism@local.widgetkit.gnome-review.zip` includes the schema XML and omits the local quote override, the root policy installer and the manually assigned metadata version. Its UUID matches the existing Prism installation. The archive declares opt-in clipboard access in its description and links to the public source. The existing regular ZIP and Debian package are for GitHub Releases.

Before uploading, the maintainer should review the source and address the following points from the [GNOME Extensions review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html).

- GNOME restricts non-GJS scripts. Prism currently uses Python for artwork processing, calendar handoff, infrastructure probes and actions, coding-agent hooks, score downloads and score keyring access. Port helpers that can use GJS and discuss any remaining exceptions with GNOME reviewers.
- Disclose the opt-in score providers and their network access. Review their terms before distribution. Keep personal API keys in the desktop keyring and use the fixture-based score preview for screenshots.
- GNOME asks developers to understand and explain the extension they submit, including AI-assisted code. Review extension lifecycle, clipboard behavior, and subprocess handling. Review the provider icons for compliance with GNOME's asset rules.
- Describe Clipboard History in the listing and explain that the optional root authenticator is a separate local setup. Without the policy, confidential entries stay locked. Verify the installed build on GNOME 48 and use screenshots that contain demonstration data.

After these checks, sign in at [GNOME Extensions upload](https://extensions.gnome.org/upload/) and submit the review archive. The GNOME team reviews submissions before they appear in the catalog.

## Public and local quote collections

Public packages contain the original Prism starter collection. The former development collection is preserved locally as `extension/assets/quotes.local.json`. The optional file takes precedence in installs from that checkout. Builds exclude it from both public archive formats. Keep it outside Git.
