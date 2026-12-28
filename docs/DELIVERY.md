# Hand a customer dashboard to another team

Give the next engineer a way to prove one number, one denial and one recovery without your laptop. Use fictional orders in the shared repository. Store tenant mappings, credentials and private acceptance contexts with the team that operates the app.

## Choose the first acceptance test

| Customer asks                       | Reproduction                                                                                            | Evidence to keep in the customer's environment                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Did a retry cost us twice?          | [AI usage workshop](https://nexusfox88.github.io/FlashBoard/templates/ai-usage/#workshop)               | The same ID and counts leave one row. Conflicting counts fail. A second customer can use the same ID.    |
| Is the old session still usable?    | [Customer portal workshop](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/#workshop) | One successful viewer read, then a 403 when replayed after revocation. The new customer can still read.  |
| Can this change understate revenue? | [Refund workshop](https://nexusfox88.github.io/FlashBoard/testing-embedded-analytics/#workshop)         | The approved ledger, an intentionally wrong draft, the corrected result and a review of affected charts. |

## Transfer ownership

- **Application team.** Document which verified login and current membership produce the tenant constraint. Map sign-out, removal and organization switches to [revocation](https://flashboard.mintlify.app/revoke-user-access). Test the old request again after each change. Change the session issuer when handing over control.
- **Data team.** Record the metric grain, time zone, rate dates, refund state and source of the independent expected answer. Restrict the database reader. Reconcile one summary, a detail view and the permitted CSV. Check a second tenant with the same source ID.
- **Release owner.** Pin the app, SDK and service versions. Run [dependency validation](https://github.com/NexusFox88/flashboard-action) on pull requests. Use protected staging for the real viewer assertions. Require fresh approval after a definition changes. Keep the prior release identifier and [rehearse a rollback](https://flashboard.mintlify.app/releases).
- **Operator.** Set the exact renderer and parent origins, configure HTTPS and back up metadata with recoverable keys. Confirm that a second engineer can [restore the service](https://flashboard.mintlify.app/metadata). Trace a failed request by ID without logging a session URL.

## Request a design partner review

[Open a public integration review](https://github.com/NexusFox88/FlashBoard/issues/new?template=design_partner.yml) with the framework, data source and a synthetic example. Name the first result that surprises you. A useful follow-up is whether another member of your team can reproduce it on a clean checkout and whether the integration still works after an upgrade.

Keep customer identities, logs, screenshots, credentials and unreleased code private. Participation requires no testimonial. Agree on any attribution separately before sharing a customer story.
