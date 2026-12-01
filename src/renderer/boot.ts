/** يضبط السمة واللغة قبل رسم React. ملف خارجي حتى تبقى script-src على 'self'. */

const theme = localStorage.getItem('octopus-theme') || 'dark'
const locale = localStorage.getItem('octopus-locale') || 'ar'
document.documentElement.dataset.theme = theme
document.documentElement.lang = locale
document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr'
