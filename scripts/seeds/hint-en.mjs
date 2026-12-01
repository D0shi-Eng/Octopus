/** الترجمة الإنجليزية لقوائم اللغات الست المفصلة. الطول يطابق القائمة العربية. */

export const hintEn = {
  javascript: {
    security: ['Review eval, Function, and strings interpolated into commands', 'Review innerHTML and document.write', 'Review tokens stored in localStorage', 'Review prototype pollution through deep merge'],
    bugs: ['Review a missing await', 'Review == that mixes null and undefined', 'Review an empty catch', 'Review a mutation of an array during iteration'],
    performance: ['Review nested loops over UI data', 'Review objects allocated on a hot path', 'Review repeated JSON.parse of the same text', 'Review event listeners that are never removed'],
    concurrency: ['Review two requests racing on the same state', 'Review a Promise without catch', 'Review an array shared across requests', 'Review a timer that is not cleared on leave'],
    testing: ['Review unhappy paths of exported functions', 'Review dependence on the real clock', 'Review a test that passes with no assert', 'Review tests that share global state and depend on order'],
    reliability: ['Review missing timeouts on network calls', 'Review retries without a cap', 'Review process.exit inside a library', 'Review assuming external JSON is valid'],
    errors: ['Review throwing a string instead of Error', 'Review a lost stack when wrapping', 'Review an HTTP 200 on failure', 'Review logging the whole object, including tokens'],
    data: ['Review dates formatted with a local string', 'Review money stored in a float', 'Review merging objects without a copy', 'Review undefined becoming a JSON field']
  },
  typescript: {
    security: ['Review any that passes text into a dangerous sink', 'Review a type assertion on external input', 'Review ts-ignore next to a trust boundary', 'Review secrets in constant types'],
    bugs: ['Review as that hides null', 'Review an unjustified !', 'Review a numeric enum compared to text', 'Review an optional used before a check'],
    performance: ['Review complex types recomputed in a hot view', 'Review cloning large objects for display', 'Review a type guard inside a huge loop'],
    concurrency: ['Review a discarded Promise<void>', 'Review shared state without narrowing', 'Review an AbortSignal that is never passed'],
    testing: ['Review a test with no expectation on the result type', 'Review a mock typed as any', 'Review a large snapshot that hides a behavior change'],
    reliability: ['Review an async function that throws with no error type', 'Review a timeout that is not represented in the type', 'Review a default that hides a missing setting'],
    errors: ['Review catch (e: any)', 'Review an unhandled union error', 'Review a discarded Result'],
    data: ['Review an interface wider than the real JSON', 'Review a partial saved as a full record', 'Review a date kept as an unchecked string']
  },
  python: {
    security: ['Review pickle and yaml.load', 'Review shell=True', 'Review verify=False', 'Review SQL built by string formatting'],
    bugs: ['Review a mutable default argument', 'Review a bare except', 'Review identity comparison with is on numbers', 'Review a file path built from input'],
    performance: ['Review a Python loop where a batch operation fits', 'Review reading a whole file with no need', 'Review pandas.apply over rows', 'Review an N+1 query inside a loop'],
    concurrency: ['Review a requests session shared across threads', 'Review time.sleep inside async', 'Review a lock held during network I/O', 'Review a shared SQLAlchemy session'],
    testing: ['Review a test that depends on dict order', 'Review a real network call inside a unit test', 'Review a fixture that changes the environment and does not restore it'],
    reliability: ['Review a missing requests timeout', 'Review retries on 4xx', 'Review a file opened without with'],
    errors: ['Review except Exception: pass', 'Review logging an exception without logger.exception', 'Review raise from None cutting the chain'],
    data: ['Review a naive datetime', 'Review float for money', 'Review json.loads without a schema']
  },
  go: {
    security: ['Review fmt.Sprintf inside SQL', 'Review tls InsecureSkipVerify', 'Review a path from input without filepath.Clean', 'Review a secret in a constant'],
    bugs: ['Review an error discarded with _', 'Review a nil pointer after an error', 'Review a response body that is not closed', 'Review shadowing of err'],
    performance: ['Review a slice allocated in a hot loop', 'Review a mutex held across the whole path', 'Review repeated JSON marshal'],
    concurrency: ['Review a goroutine without context cancellation', 'Review a leaked channel', 'Review a map without a lock', 'Review WaitGroup.Add inside the goroutine'],
    testing: ['Review t.Fatal after starting a goroutine', 'Review t.Parallel on shared state', 'Review comparing an error to text'],
    reliability: ['Review an http.Client without Timeout', 'Review a retry without context', 'Review defer inside a loop'],
    errors: ['Review returning an error without %w', 'Review logging and then continuing after a fatal error', 'Review panic inside a library'],
    data: ['Review time without a Location', 'Review JSON without required fields', 'Review float64 for a large identifier']
  },
  rust: {
    security: ['Review unsafe without an invariant', 'Review Command::new with input', 'Review unwrap on external data', 'Review a secret in include_str'],
    bugs: ['Review unwrap outside a test', 'Review clone hiding an ownership problem', 'Review an index without a bounds check', 'Review expect with a generic message'],
    performance: ['Review clone inside a loop', 'Review String where &str is enough', 'Review a Mutex held across a long section'],
    concurrency: ['Review blocking inside async', 'Review inconsistent lock order', 'Review an unbounded channel', 'Review Send/Sync bypassed with unsafe'],
    testing: ['Review a test that depends on order', 'Review a permanent #[ignore]', 'Review assert_eq on a generic error'],
    reliability: ['Review an HTTP client with no timeout', 'Review ? that drops context', 'Review a file with no size limit'],
    errors: ['Review anyhow without context in a public library', 'Review panic in a library function', 'Review an error that is not shown safely to the user'],
    data: ['Review NaN in a comparison', 'Review a time without a zone', 'Review a string conversion without validation']
  },
  sql: {
    security: ['Review dynamic execution with input', 'Review a PUBLIC privilege', 'Review SECURITY DEFINER without a pinned path', 'Review data leaked in an error message'],
    bugs: ['Review NULL in an equality comparison', 'Review case-sensitive collation', 'Review a transaction without the right lock', 'Review an UPDATE without WHERE'],
    performance: ['Review a missing index on a common filter', 'Review SELECT *', 'Review a function on an indexed column that blocks the index', 'Review a join that is not needed'],
    concurrency: ['Review an isolation level that does not fit a balance', 'Review a long lock inside a transaction', 'Review a read then a write without a lock'],
    testing: ['Review a constraint without a rejection test', 'Review a migration without a down test', 'Review fixture data that changes with the time zone'],
    reliability: ['Review a transaction held open across a network wait', 'Review a deferred constraint that hides the error', 'Review a delete without a limit'],
    errors: ['Review RAISE without SQLSTATE', 'Review an error swallowed in a procedure', 'Review a message that reveals the table shape'],
    data: ['Review FLOAT for money', 'Review TIMESTAMP without a zone', 'Review text for an identifier that is assumed numeric']
  }
}

export const defaultsEn = {
  security: (name) => [`Look for dynamic execution in ${name}`, `Look for input concatenated into a query or command`, `Look for certificate verification turned off`, `Look for a secret in a constant or a shipped example`],
  bugs: (name) => [`Review empty values before use in ${name}`, `Review bounds errors in loops`, `Review resources that stay open on an exception`, `Review comparisons that mix types`],
  performance: (name) => [`Review repeated work inside a ${name} loop`, `Review a full read where a slice is enough`, `Review a lock or wait on the hot path`, `Review a recomputation whose inputs do not change`],
  concurrency: (name) => [`Review shared state without synchronization in ${name}`, `Review a task started with no cancellation`, `Review a lock held during an external wait`, `Review an unstable lock order`],
  testing: (name) => [`Review failure behavior, not only success, in ${name}`, `Review a test that calls a real network`, `Review state shared between tests`, `Review a missing assertion that passes silently`],
  reliability: (name) => [`Review a missing timeout on an external call in ${name}`, `Review a retry without a cap`, `Review assuming the file or network is available`, `Review a process that is not cleaned up on cancel`],
  errors: (name) => [`Review a handler that swallows the error in ${name}`, `Review an error message that reveals a secret or an internal path`, `Review a lost cause when wrapping`, `Review continuing after a critical failure`],
  data: (name) => [`Review how money and time are represented in ${name}`, `Review parsing an external structure without validation`, `Review an encoding that assumes ASCII`, `Review a large identifier passed through a float`]
}
