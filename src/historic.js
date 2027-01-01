// The historic buildings, by OSM id: churches, palaces, museums, theatres and other old or listed houses (achievements.js). Picked by
// hand from the names and tags in data/osm_raw.json. Not here: what can't fall anyway (the castles, the mechanic's church, the weapon shop's Palača Urbanc).
// Želiv has none: its one, the monastery, can't.
const LJUBLJANA = {
  w176486012: 'Stolnica sv. Nikolaja', w153973212: 'Cerkev sv. Jakoba', w23190272: 'Cerkev sv. Cirila in Metoda', w179747118: 'Uršulinska cerkev',
  w186547099: 'Evangeličanska cerkev', w1013878903: 'Križevniška cerkev', w1023726466: 'Cerkev sv. Florijana', w24785631: 'Narodna galerija',
  r15308063: 'Narodni muzej', r15308087: 'Moderna galerija', r15308062: 'Rimski lapidarij', w1254156821: 'Šolski muzej', w179746610: 'Opera',
  w186812279: 'Drama', w1035430677: 'Slovenska filharmonija', w176478451: 'Lutkovno gledališče', w42423765: 'NUK', r3159463: 'Univerza',
  r4089569: 'Vrhovno sodišče', r2355554: 'Kresija', r2355555: 'Škofijski dvorec', r15014105: 'Semenišče', w177268778: 'Zoisova palača',
  w976077232: 'Palača Schellenburg', r19956312: 'Palača Schellenburg', w122121403: 'Kazina', w176486124: 'Mahrova hiša',
  w235168944: 'Nebotičnik', w184158303: 'Plečnikove arkade', w1054077353: 'Stara elektrarna', w884199228: 'Zoisova piramida', w1364743315: 'Plečnikove šance',
  w773826107: 'Glavna pošta', w995929360: 'SAZU', w184158302: 'Spomeniška hiša', w549938167: 'Spomeniška hiša', w1120206545: 'Spomeniška hiša', w1158038900: 'Spomeniška hiša',
};
const PIRAN = {
  w108130577: 'Mestna hiša', w263289101: 'Sv. Frančišek', w263964411: 'Vila Piranesi', w263964673: 'Palača Trevisini', w281327649: 'Sv. Rok',
  w460587714: 'Gledališče Tartini', w461181328: 'Svetilnik', w461181329: 'Marija Zdravja', w463657707: 'Okrajno sodišče', w464758092: 'Benečanka',
  w464759235: 'Palača Gabrielli', w466419092: 'Sv. Jurij', w466419094: 'Zvonik', w466419095: 'Krstilnica', w467218856: 'Sv. Štefan',
  w494027179: 'Sv. Peter', w494027757: 'Stara bolnišnica', w1249103226: 'Cerkev sv. Donata', w1249103228: 'Marija Snežna', w1249103229: 'Marija Tolažnica',
};
export const HISTORIC = new Map(Object.entries({ ...LJUBLJANA, ...PIRAN }));
