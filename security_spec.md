# Security Specification - Future Goals Integration

## Data Invariants
1. Goals, habits, tasks, and journal entries MUST belong to a specific authenticated user.
2. Users can only read, write, update, or delete their own data.
3. Sub-goals and steps are nested within the Goal document to maintain atomic consistency and simplify access control (they inherit the Goal's ownership).
4. All IDs must be valid strings of reasonable length.
5. Status changes (completed) must be boolean.

## The "Dirty Dozen" Payloads (Deny cases)
1. **Identity Theft**: User A tries to read User B's goals.
2. **Owner Spoofing**: User A tries to create a goal with `userId` set to User B's UID.
3. **Ghost Field Injection**: User tries to add an `isAdmin: true` field to a goal.
4. **ID Poisoning**: User tries to use a 1MB string as a Goal ID.
5. **Orphaned Write**: (N/A for nested subgoals, but for other collections) Creating a task for a non-existent date.
6. **Immutable Field Mutation**: User tries to change the `createdAt` timestamp of a goal after creation.
7. **Cross-User Update**: User A tries to update the title of User B's goal.
8. **Malicious Content**: User tries to set a goal title that is a 2MB string.
9. **State Shortcut**: (N/A for simple boolean)
10. **Unauthorized List Query**: User A tries to list all goals in the system without a `where('userId', '==', uid)` clause.
11. **PII Leak**: (N/A for goals, but for users) Unauthorized reading of private user info.
12. **Batch Inconsistency**: Trying to update a goal's `updatedAt` without using `request.time`.

## Test Scenarios (Abstract)
- `get(/goals/goal1)` where goal1.userId != auth.uid -> DENY
- `create(/goals/newGoal)` where newGoal.userId != auth.uid -> DENY
- `update(/goals/goal1)` where goal1.userId == auth.uid but trying to change `userId` -> DENY
- `update(/goals/goal1)` where goal1.userId == auth.uid but trying to change `createdAt` -> DENY
- `list(/goals)` without userId filter -> DENY
