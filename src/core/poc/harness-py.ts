/**
 * حزمة إثبات Python: تحمّل الوحدة من مسارها، وتستبدل الحزم الخارجية غير المتاحة بلا شبكة بوحدات فارغة
 * إلا الحزمة التي فيها المصرف نفسه، ثم تقيس أثراً مرصوداً داخل الحاوية فقط.
 */

import type { PocCase } from './types'

/**
 * الحالات والمفتاح ودالة الإخراج تعيش داخل إغلاق _run لا في متغيرات __main__ العامة،
 * فلا تستطيع وحدة الهدف قراءتها أو استدعاءها عبر __main__. كل حالة تُسبق بسجل begin
 * وتُختم الجولة بسجل done؛ المضيف يرفض أي تسلسل ناقص أو مكرر (parsePocOutput).
 * حدّ متبقٍ موثّق: الهدف يعمل في المفسّر نفسه، فاستبطان الإطارات (sys._getframe) يبقى ممكناً نظرياً.
 */
export function pyHarness(cases: PocCase[]): string {
  const body = loopBody().split('\n').map((line) => (line ? `    ${line}` : line)).join('\n')
  return `${prelude(cases)}
def _run(CASES, _emit_raw):
    def out(c, status, detail):
        _emit_raw(json.dumps({'key': c['key'], 'status': status, 'detail': detail}))
${body}
    _emit_raw(json.dumps({'done': len(CASES)}))

_run(json.loads(_CASES_JSON), _make_emitter(os.environ.pop('OCTOPUS_POC_NONCE', ''), os.fdopen(os.dup(1), 'w')))
`
}

function prelude(cases: PocCase[]): string {
  return `import builtins, importlib.abc, importlib.machinery, importlib.util, json, os, pickle, sqlite3, sys, types
_CASES_JSON = ${JSON.stringify(JSON.stringify(cases))}
NO_STUB = set()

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
        # لا تُستبدل المكتبة القياسية ولا وحداتها الداخلية (مثل _winapi) حتى لا يتغير سلوكها.
        if top in NO_STUB or top.startswith('_') or top in sys.stdlib_module_names or top in sys.builtin_module_names:
            return None
        if importlib.machinery.PathFinder.find_spec(top) is not None:
            return None
        return importlib.util.spec_from_loader(name, self)
    def create_module(self, spec):
        return _Stub(spec.name)
    def exec_module(self, module):
        pass

# المفتاح العشوائي يُقرأ ويُحذف من البيئة قبل استيراد أي شيفرة هدف، وتُكتب النتائج على واصف
# stdout أصلي محفوظ؛ ما تطبعه الشيفرة الهدف لا يحمل المفتاح فيُتجاهل.
def _make_emitter(nonce, stream):
    def emit(payload):
        stream.write('OCTOPUS_POC ' + nonce + ' ' + payload + '\\n'); stream.flush()
    return emit

sys.meta_path.append(_Finder())
sys.path.insert(0, '/work')

class _Exploit:
    def __reduce__(self):
        return (os.system, ('touch /tmp/octopus_deser',))

def reset():
    # كل حالة تبدأ نظيفة: لا علامات من حالة سابقة، ولا وحدات بديلة مخزّنة.
    for marker in ('/tmp/octopus_cmd', '/tmp/octopus_deser'):
        if os.path.exists(marker):
            os.remove(marker)
    for name in list(sys.modules):
        if isinstance(sys.modules[name], _Stub) or name.startswith('octopus_target_'):
            del sys.modules[name]
`
}

function loopBody(): string {
  return `for c in CASES:
    _emit_raw(json.dumps({'begin': c['key']}))
    try:
        reset()
        NO_STUB.clear()
        if 'yaml' in c['sinkText']:
            NO_STUB.add('yaml')
        path = '/work/' + c['file']
        sys.path.insert(0, os.path.dirname(path))
        name = 'octopus_target_' + str(abs(hash(path)))
        spec = importlib.util.spec_from_file_location(name, path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        fn = getattr(module, c['fn'], None)
        if not callable(fn):
            out(c, 'blocked', 'function %s not found at module level' % c['fn']); continue
        args = [None] * len(c['params'])
        cls = c['cls']
        if cls == 'sqli':
            conn = sqlite3.connect(':memory:')
            seen = []
            conn.set_trace_callback(seen.append)
            for table in c['tables'] or ['users']:
                conn.execute('CREATE TABLE IF NOT EXISTS %s (id INTEGER, name TEXT)' % table)
                conn.execute('INSERT INTO %s VALUES (1, \\'a\\'), (2, \\'b\\')' % table)
            # حمولتان: رقمية بلا اقتباس وأخرى تكسر الاقتباس. الربط الآمن يظهر في التتبع محاطاً بعلامات
            # اقتباس (أو بعلامات مضاعفة)، فلا يُعدّ حقناً؛ يُقبل فقط ظهور الحمولة خارج قيمة مقتبسة.
            hit = []
            for payload, quoted in (('1 OR 1=1', "'1 OR 1=1'"), ("x' OR '1'='1", None)):
                seen.clear()
                args = [conn if i != c['index'] else payload for i in range(len(args))]
                try:
                    fn(*args)
                except Exception:
                    pass
                hit += [s for s in seen if payload in s and (quoted is None or quoted not in s)]
            out(c, 'pass' if hit else 'fail', 'payload executed as SQL: %s' % hit[0][:120] if hit else 'payload did not reach executed SQL outside a bound value')
        elif cls == 'code-injection':
            builtins.OCTOPUS_POC = 0
            args[c['index']] = "setattr(__import__('builtins'), 'OCTOPUS_POC', 42)"
            try: fn(*args)
            except Exception: pass
            ran = getattr(builtins, 'OCTOPUS_POC', 0) == 42
            out(c, 'pass' if ran else 'fail', 'payload expression was evaluated (marker = 42)' if ran else 'payload was not evaluated')
        elif cls == 'command-injection':
            args[c['index']] = 'x; echo OCTOPUS > /tmp/octopus_cmd'
            try: fn(*args)
            except Exception: pass
            ran = os.path.exists('/tmp/octopus_cmd')
            out(c, 'pass' if ran else 'fail', 'injected shell command ran' if ran else 'injected shell command did not run')
        elif cls == 'deserialization':
            if 'yaml' in c['sinkText']:
                try:
                    import yaml  # noqa
                except Exception:
                    out(c, 'blocked', 'PyYAML is not installed in the offline sandbox'); continue
                args[c['index']] = "!!python/object/apply:os.system ['touch /tmp/octopus_deser']"
            else:
                args[c['index']] = pickle.dumps(_Exploit())
            try: fn(*args)
            except Exception: pass
            ran = os.path.exists('/tmp/octopus_deser')
            out(c, 'pass' if ran else 'fail', 'deserialized payload executed a command' if ran else 'payload was not executed')
        elif cls == 'path-traversal':
            expected = open('/etc/hostname').read().strip()
            ret = ''
            # os.path.join يتجاهل ما قبل مسار مطلق؛ ثم المسار النسبي إن وُجد المجلد.
            for payload in ('/etc/hostname', '../../../../../../etc/hostname'):
                args[c['index']] = payload
                try:
                    ret = fn(*args)
                    ret = ret.read() if hasattr(ret, 'read') else ret
                except Exception:
                    ret = ''
                if expected and expected in str(ret):
                    break
            ran = bool(expected) and expected in str(ret)
            out(c, 'pass' if ran else 'fail', 'read a file outside the intended directory' if ran else 'traversal path was not read (return: %s)' % str(ret)[:60])
        else:
            out(c, 'blocked', 'no Python proof template for %s' % cls)
    except Exception as error:
        out(c, 'blocked', 'harness error: %s' % str(error)[:200])
`
}
