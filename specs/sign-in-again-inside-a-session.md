# Sign in again without leaving the session

When Shannon's sign-in lapses mid-session, the next message fails with "Your sign-in to Shannon has
lapsed; run: shannon login, then send your message again." In practice the developer closes the
session, runs `shannon login`, and starts a new one, losing their place.

## Goal

A lapsed sign-in is renewed from inside the session: the developer is sent through the same browser
sign-in `shannon login` uses, and the failed message is sent again once it succeeds, without
restarting `shannon`.

## To settle before planning

- Whether the agent process picks up a new token without restarting (the provider resolves the
  `cf-access-token` header per request, or caches it), found by reading the provider code.
- Whether renewal starts by itself on the first lapsed request or from a `/login`-style command,
  decided with the user.
- What happens to a message in flight, and to a run with no terminal (`-p`), where there is nobody
  to sign in.

## Done when

An e2e spec signs in, lets the session lapse, sends a message, completes the sign-in the session
starts, and sees the reply to that message in the same session.
