/** شكل المجلد كما تراه الواجهة. بلا وصول إلى القرص. */

export interface ProjectShape {
  kind: 'project' | 'empty' | 'parent' | 'not-project'
  name: string
  children: string[]
  messageAr: string
  messageEn: string
}
