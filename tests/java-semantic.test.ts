/** قواعد Java الدلالية: مصادر Servlet إلى مصارف JDBC وRuntime وjava.io والكتابة إلى الاستجابة. */
import { describe, expect, it } from 'vitest'
import { analyzeFile } from '../src/core/analysis/semantic'

const servlet = (body: string) => [
  'public class Demo extends HttpServlet {',
  '  public void doPost(HttpServletRequest request, HttpServletResponse response) throws IOException {',
  ...body.split('\n').map((line) => '    ' + line),
  '  }',
  '}'
].join('\n')

const classes = (body: string) => analyzeFile('src/Demo.java', servlet(body)).filter((item) => item.flow).map((item) => item.cls)

describe('Java semantic rules', () => {
  it('traces request parameters into SQL, commands, files and HTML output', () => {
    expect(classes('String id = request.getParameter("id");\nString sql = "SELECT * FROM users WHERE id = " + id;\nstatement.executeQuery(sql);')).toContain('sqli')
    expect(classes('String host = request.getHeader("X-Host");\nRuntime.getRuntime().exec("ping " + host);')).toContain('command-injection')
    expect(classes('String name = request.getParameter("f");\nFile file = new File("/data/" + name);')).toContain('path-traversal')
    expect(classes('String q = request.getParameter("q");\nresponse.getWriter().println("<p>" + q + "</p>");')).toContain('xss')
  })

  it('does not report constants, numeric conversion, escaping, or bound parameters', () => {
    expect(classes('statement.executeQuery("SELECT * FROM users");')).toEqual([])
    expect(classes('int id = Integer.parseInt(request.getParameter("id"));\nstatement.executeQuery("SELECT * FROM t WHERE id = " + id);')).toEqual([])
    expect(classes('String q = request.getParameter("q");\nresponse.getWriter().println(ESAPI.encoder().encodeForHTML(q));')).toEqual([])
    expect(classes('String id = request.getParameter("id");\nPreparedStatement ps = conn.prepareStatement("SELECT * FROM t WHERE id = ?");\nps.setString(1, id);\nps.executeQuery();')).toEqual([])
    // كائن الاستجابة نفسه ليس مصدراً ملوّثاً.
    expect(classes('response.getWriter().println("ok");')).toEqual([])
  })
})
