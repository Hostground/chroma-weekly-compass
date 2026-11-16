/* 1.8.107: vaste Kasteelhoeve-categorieën en automatische herkenning uit de titel. */
(function () {
  const WP = window.WP = window.WP || {};
  const RULES = [
    ['Externen', ['extern', 'aannemer', 'leverancier', 'firma']],
    ['Paarden & Stallen', ['mest', 'paard', 'stal', 'hooi', 'paddock', 'box', 'voeder', 'stro']],
    ['Weides & Hekwerk', ['wei', 'draad', 'hek', 'afsluiting', 'koe', 'paal']],
    ['Tuin & Maaien', ['maai', 'snoei', 'onkruid', 'haag', 'hagen', 'berenklauw', 'gras', 'water geven', 'tuin', 'blad']],
    ['Techniek & Onderhoud', ['tractor', 'machine', 'onderhoud', 'herstel', 'dak', 'goot', 'filter', 'olie', 'lamp', 'pomp']],
  ];
  WP.TASK_CATEGORIES = RULES.map((r) => r[0]);
  /** Geeft de best passende categorie terug, of '' wanneer niets past. */
  WP.guessTaskCategory = function (title, desc) {
    const t = String((title || '') + ' ' + (desc || '')).toLowerCase();
    if (!t.trim()) return '';
    for (const [cat, words] of RULES) if (words.some((w) => t.includes(w))) return cat;
    return '';
  };
})();
