(function (root) {
  const T = {
    uk: {
      appName: 'Сніг на робочому столі',
      subtitle: 'Зробіть свій екран по-новорічному затишним',
      lang: 'Мова',
      on: 'Сніг падає', off: 'Сніг вимкнено',
      snow: 'Сніг', amount: 'Кількість', size: 'Розмір сніжинок', speed: 'Швидкість', wind: 'Вітер',
      calm: 'штиль', left: 'вліво', right: 'вправо',
      look: 'Вигляд', shape: 'Форма сніжинок', star: 'Сніжинки', dot: 'Кружечки', mix: 'Змішано',
      windows: 'Сніг лягає на вікна', gnomes: 'Гноми з лопатами', pile: 'Сніг на панелі задач / Dock', garland: 'Гірлянда вгорі екрана',
      system: 'Система', autostart: 'Запускати разом із системою', hideFullscreen: 'Ховати у повноекранних програмах',
      preview: 'Попередній перегляд', reset: 'Скинути', done: 'Готово',
      trayOn: 'Сніг падає', shake: 'Струсити сніг з вікон', pause: 'Пауза на 1 годину', resume: 'Продовжити снігопад',
      settings: 'Налаштування…', quit: 'Вийти',
      dockAccess: 'Дозволити сніг на Dock…'
    },
    en: {
      appName: 'Desktop Snow',
      subtitle: 'Make your screen feel like New Year',
      lang: 'Language',
      on: 'Snow is falling', off: 'Snow is off',
      snow: 'Snow', amount: 'Amount', size: 'Flake size', speed: 'Speed', wind: 'Wind',
      calm: 'calm', left: 'left', right: 'right',
      look: 'Look', shape: 'Flake shape', star: 'Flakes', dot: 'Dots', mix: 'Mixed',
      windows: 'Snow settles on windows', gnomes: 'Gnomes with shovels', pile: 'Snow on the taskbar / Dock', garland: 'Garland across the top',
      system: 'System', autostart: 'Start with the system', hideFullscreen: 'Hide in full-screen apps',
      preview: 'Preview', reset: 'Reset', done: 'Done',
      trayOn: 'Snow is falling', shake: 'Shake snow off windows', pause: 'Pause for 1 hour', resume: 'Resume snowfall',
      settings: 'Settings…', quit: 'Quit',
      dockAccess: 'Allow snow on the Dock…'
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else root.I18N = T;
})(this);
