# Motion Specification

Motion communicates state changes without delaying critical actions.

- `instant`: 0ms, for destructive/cancelled feedback.
- `fast`: 100-150ms, for button press and small reveals.
- `standard`: 180-240ms, for sheets and state transitions.
- `reduced`: disable decorative movement; retain opacity or instant state changes.

Never animate network retries indefinitely. Offline/queued states show deterministic progress and stop with a visible retry action.
