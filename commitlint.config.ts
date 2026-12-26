import { RuleConfigSeverity, type UserConfig } from "@commitlint/types";

// The title of a pull request is the subject of the commit that squashing
// it puts on main, and release-please reads that subject.
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    // Any scope, so that a new part of the code needs no new rule, but
    // spelled one way in the changelog.
    "scope-case": [RuleConfigSeverity.Error, "always", "lower-case"],
    // The body is free: it may quote a log or a URL whole.
    "body-max-line-length": [RuleConfigSeverity.Disabled],
    "footer-max-line-length": [RuleConfigSeverity.Disabled],
  },
} satisfies UserConfig;
