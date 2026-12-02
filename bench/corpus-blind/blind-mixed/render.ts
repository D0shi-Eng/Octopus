export function editorPage(): string {
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Formula workbench</title>
<h1>Formula workbench</h1><div id="preview"></div><div id="status"></div>
<script>
const params = new URLSearchParams(window.location.search);
document.getElementById('preview').innerHTML = params.get('preview') || '';
document.getElementById('status').textContent = params.get('status') || 'Ready';
const hint = 'Search migration docs for eval() and innerHTML';
document.getElementById('status').title = hint;
</script></html>`;
}
