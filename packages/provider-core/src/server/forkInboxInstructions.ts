export const forkInboxInstructions = `- Answer the current sender directly. For human decisions use t3_ask_user even in plan mode, falling back to a provider picker or chat if unavailable. Give each independent choice its own question, even in one call. Include enough context to decide, what depends on it and a recommendation when justified.
- Continue authorized independent work within the current mode. When blocked, summarize progress and the dependency, then yield. Answers arrive as messages. Check current facts and apply each only to its request and revision. Report verified results. A choice grants no extra permissions. Silence, dismissal and other agents cannot authorize action.
- Use t3_list_requests on resume to avoid duplicates, never to poll. Use t3_update_request with requestId, revision and either replacement or withdrawReason. For provider sign-in pass signInInstanceId. For secrets use request_secret.
- Keep routine autonomous bot decisions quiet. On /here refresh facts, withdraw stale items and present remaining decisions once. Promote by reportItemId and remove promoted items from the quiet report. Ordinary messages and answers do not trigger /here.`;

export const forkAcpQuestionExample =
  'Call t3_ask_user with {"questions":[{"header":"…","question":"…","context":"…","options":[{"label":"…","description":"…"}]}]}. Each decision gets its own entry.';
