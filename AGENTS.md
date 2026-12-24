# PM-Stronghold

Treat every commit, branch, tag and distributable as public. Stronghold is
open source. Probably Multiplayer (PM) is a separate closed-source dependency.

- Work on `dev`. Squash approved releases into a single commit on `main`,
  at most three times per day. Keep publication and visibility changes explicit.
- Use the Party integration contract and synthetic fixtures. The sole approved
  internal client call is `ProbablyMultiplayer.SocialImages.Bind` for rendering
  avatars and stickers. This exception covers the call only.
- Keep PM implementation code, private module names and paths, nonpublic URLs,
  deployment details, credentials, real player data and logs out of source,
  tests, docs, commit messages, screenshots and archives. Store private checks
  and notes under the ignored `.local/` directory. Public checks must run
  without a PM source checkout.
- Review staged changes and archive contents before pushing or publishing.
  Check the history of all branches and tags before making the repository
  public. If a private reference is already committed, flag it before release.
- Report missing or broken dependencies promptly. Announce installations and
  upgrades in advance, including their purpose and scope.
