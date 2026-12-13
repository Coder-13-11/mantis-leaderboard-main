# Recover a refresh blocked on KellisLab/mantis-cli

First confirm that the CLI repository still exists under the configured name.
If it moved, correct the tracked repository rather than creating a new token.
If it still exists, restore its read access on the existing ORG_READ_TOKEN, or
configure the optional Actions secret MANTIS_CLI_READ_TOKEN with the same
read permissions, scoped only to KellisLab/mantis-cli. No write access is needed.

Run Update Leaderboard manually. Check that the CLI listing and the rest of
the build succeed, then verify the generated timestamp on the published site.
If neither credential arrangement grants access, the run must still fail:
an unreadable repository is not evidence of zero contributions.
