/**
 * حزمة إثبات Python بعزل عملياتي: مفسّر أب يحمل المفتاح العشوائي وقناة النتائج، ويشغّل كل حالة
 * في مفسّر ابن مستقل (`python -I`) لا يرث المفتاح ولا يملك أي مرجع لقناة الأب.
 *
 * ما يُرصد خارج الابن (أوامر الصدفة وفك التسلسل) يحكم عليه الأب وحده عبر ملف علامة بمسار عشوائي
 * لكل حالة؛ فلا تستطيع شيفرة الهدف تزوير حالة أخرى ولا كسر تسلسل السجلات. الحدّ المتبقي: ما يُرصد
 * داخل الابن (حقن SQL وeval وقراءة المسار) يستطيع هدف خبيث تزييفه لحالته هو فقط، لا لغيرها.
 */

import type { PocCase } from './types'

export interface PyHarnessOptions {
  /** جذر نسخة المشروع؛ داخل الحاوية `/work`. */
  root?: string
  /** مهلة كل حالة بالثواني. */
  caseTimeoutSec?: number
}

export function pyHarness(cases: PocCase[], options: PyHarnessOptions = {}): string {
  const root = options.root ?? '/work'
  const timeout = options.caseTimeoutSec ?? 20
  return `import json, os, secrets, shutil, subprocess, sys, tempfile
_CASES = json.loads(${JSON.stringify(JSON.stringify(cases))})
_ROOT = ${JSON.stringify(root)}
_CHILD = ${JSON.stringify(childSource())}
# التحقق من الأثر خارج الابن: هذه الأصناف يحكم عليها الأب بوجود ملف العلامة فقط.
_PARENT_OBSERVED = {'command-injection', 'deserialization'}

def _main(nonce, stream):
    def emit(payload):
        stream.write('OCTOPUS_POC ' + nonce + ' ' + json.dumps(payload) + '\\n'); stream.flush()
    for c in _CASES:
        emit({'begin': c['key']})
        status, detail = _run_case(c)
        emit({'key': c['key'], 'status': status, 'detail': detail})
    emit({'done': len(_CASES)})

# بعد كل حالة تُقتل كل عملية أخرى (الأب هو PID 1 في الحاوية): عملية خلفية تركها هدف سابق
# لا تبقى لتزرع علامة في حالة لاحقة. خارج الحاوية (/proc غير موجود) لا يُقتل شيء.
def _reap():
    if not os.path.isdir('/proc') or os.getpid() != 1:
        return
    import signal
    for _ in range(3):
        others = [int(p) for p in os.listdir('/proc') if p.isdigit() and int(p) != 1]
        if not others:
            return
        for pid in others:
            try:
                os.kill(pid, signal.SIGKILL)
            except Exception:
                pass
        try:
            while os.waitpid(-1, os.WNOHANG)[0]:
                pass
        except ChildProcessError:
            pass

def _run_case(c):
    token = secrets.token_hex(16)
    scratch = tempfile.mkdtemp(prefix='octopus_case_')
    marker = os.path.join(scratch, 'm_' + secrets.token_hex(8))
    job = dict(c, root=_ROOT, token=token, marker=marker)
    try:
        proc = subprocess.run([sys.executable, '-I', '-c', _CHILD], input=json.dumps(job), capture_output=True, text=True, timeout=${timeout}, cwd=scratch)
    except subprocess.TimeoutExpired:
        return 'blocked', 'case timed out'
    finally:
        _reap()
        fired = os.path.exists(marker)
        shutil.rmtree(scratch, ignore_errors=True)
    prefix = 'OCTOPUS_CHILD ' + token + ' '
    lines = [line[len(prefix):] for line in proc.stdout.splitlines() if line.startswith(prefix)]
    if len(lines) != 1:
        return 'blocked', 'child produced %d result records (exit %s)' % (len(lines), proc.returncode)
    try:
        row = json.loads(lines[0])
        status, detail = str(row['status']), str(row['detail'])
    except Exception:
        return 'blocked', 'unreadable child result'
    if status == 'blocked' or c['cls'] not in _PARENT_OBSERVED:
        return status, detail
    return ('pass', 'side effect observed by the parent: ' + detail) if fired else ('fail', 'no side effect observed by the parent')

_main(os.environ.pop('OCTOPUS_POC_NONCE', ''), os.fdopen(os.dup(1), 'w'))
`
}

/** شيفرة الابن: تقرأ حالة واحدة من stdin، تحمّل الهدف، تجرّب الحمولة، وتطبع سجلاً واحداً بالرمز. */
function childSource(): string {
  return `import builtins, importlib.abc, importlib.machinery, importlib.util, json, os, pickle, sqlite3, sys, types
c = json.loads(sys.stdin.read())
_TOKEN = c.pop('token')
_OUT = os.fdopen(os.dup(1), 'w')
def out(status, detail):
    _OUT.write('OCTOPUS_CHILD ' + _TOKEN + ' ' + json.dumps({'status': status, 'detail': detail}) + '\\n'); _OUT.flush()
NO_STUB = {'yaml'} if 'yaml' in c['sinkText'] else set()

class _Stub(types.ModuleType):
    def __getattr__(self, name):
        if name.startswith('__'):
            raise AttributeError(name)
        return _Stub(name)
    def __call__(self, *a, **k):
        return _Stub('call')

class _Finder(importlib.abc.MetaPathFinder, importlib.abc.Loader):
    def find_spec(self, name, path, target=None):
        top = name.split('.')[0]
        if top in NO_STUB or top.startswith('_') or top in sys.stdlib_module_names or top in sys.builtin_module_names:
            return None
        if importlib.machinery.PathFinder.find_spec(top) is not None:
            return None
        return importlib.util.spec_from_loader(name, self)
    def create_module(self, spec):
        return _Stub(spec.name)
    def exec_module(self, module):
        pass

marker = c['marker']
class _Exploit:
    def __reduce__(self):
        return (os.system, ('touch ' + marker,))

def call(fn, args):
    try:
        return fn(*args)
    except Exception:
        return None

def main():
    sys.meta_path.append(_Finder())
    path = os.path.join(c['root'], c['file'])
    sys.path.insert(0, c['root'])
    sys.path.insert(0, os.path.dirname(path))
    spec = importlib.util.spec_from_file_location('octopus_target', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    fn = getattr(module, c['fn'], None)
    if not callable(fn):
        return out('blocked', 'function %s not found at module level' % c['fn'])
    args = [None] * len(c['params'])
    cls, index = c['cls'], c['index']
    if cls == 'sqli':
        conn = sqlite3.connect(':memory:')
        seen = []
        conn.set_trace_callback(seen.append)
        for table in c['tables'] or ['users']:
            conn.execute('CREATE TABLE IF NOT EXISTS %s (id INTEGER, name TEXT)' % table)
            conn.execute("INSERT INTO %s VALUES (1, 'a'), (2, 'b')" % table)
        # الربط الآمن يظهر في التتبع مقتبساً فلا يُعدّ حقناً؛ يُقبل فقط ظهور الحمولة خارج قيمة مقتبسة.
        hit = []
        for payload, quoted in (('1 OR 1=1', "'1 OR 1=1'"), ("x' OR '1'='1", None)):
            seen.clear()
            call(fn, [conn if i != index else payload for i in range(len(args))])
            hit += [s for s in seen if payload in s and (quoted is None or quoted not in s)]
        return out('pass', 'payload executed as SQL: %s' % hit[0][:120]) if hit else out('fail', 'payload did not reach executed SQL outside a bound value')
    if cls == 'code-injection':
        builtins.OCTOPUS_POC = 0
        args[index] = "setattr(__import__('builtins'), 'OCTOPUS_POC', 42)"
        call(fn, args)
        ran = getattr(builtins, 'OCTOPUS_POC', 0) == 42
        return out('pass' if ran else 'fail', 'payload expression was evaluated (marker = 42)' if ran else 'payload was not evaluated')
    if cls == 'command-injection':
        args[index] = 'x; touch ' + marker
        call(fn, args)
        return out('fail', 'injected shell command')
    if cls == 'deserialization':
        if 'yaml' in c['sinkText']:
            try:
                import yaml  # noqa
            except Exception:
                return out('blocked', 'PyYAML is not installed in the offline sandbox')
            args[index] = "!!python/object/apply:os.system ['touch %s']" % marker
        else:
            args[index] = pickle.dumps(_Exploit())
        call(fn, args)
        return out('fail', 'deserialized payload executed a command')
    if cls == 'path-traversal':
        try:
            expected = open('/etc/hostname').read().strip()
        except Exception:
            return out('blocked', 'no reference file to read')
        ret = ''
        for payload in ('/etc/hostname', '../../../../../../etc/hostname'):
            args[index] = payload
            ret = call(fn, args)
            ret = ret.read() if hasattr(ret, 'read') else ret
            if expected and expected in str(ret):
                break
        ran = bool(expected) and expected in str(ret)
        return out('pass' if ran else 'fail', 'read a file outside the intended directory' if ran else 'traversal path was not read (return: %s)' % str(ret)[:60])
    return out('blocked', 'no Python proof template for %s' % cls)

try:
    main()
except BaseException as error:
    out('blocked', 'harness error: %s' % str(error)[:200])
`
}
