"""The game's maps, for the data tools: where each is, where its files go and what is special about it.

Every tool takes `--map NAME` (default ljubljana). src/maps.js has the game's side of the same maps.
"""
import os
import sys

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')

MAPS = {
    'ljubljana': dict(
        dir=DATA,
        photo='Ortofoto 2025: © Mestna občina Ljubljana',   # what the game shows (fetch_photos.py), not ortho.jpg
        center=(46.05090, 14.50650),   # Tromostovje, nudged south-east to take in the castle hill edge
        castle=((46.048996, 14.50848), 60),   # the courtyard, and how far round it buildings are the castle's
        middle=(490, 555),             # Tromostovje: the first race track goes past it
    ),
    'piran': dict(
        dir=os.path.join(DATA, 'piran'),
        center=(45.52780, 13.56880),   # from the Punta lighthouse to the hill outside the town walls
        castle=None,                   # OSM tags the town walls (historic=citywalls) by themselves
        middle=(480, 592),             # Tartinijev trg
        # medieval lanes are narrower than a tank: every street gets at least this much room either side of its
        # centreline (metres; collision only, the houses look as they are), stepped lanes too
        # buildings with a facade of their own; churches are found by their tags
        uses={'w464758092': 'gothic',   # Benečanka, the red Venetian house on the square
              'w461181328': 'church',   # the lighthouse, once St Clement's church
              'w466419094': 'church', 'w1249103228': 'church', 'w1249103229': 'church',
              # the town hall, theatre, court, Vila Piranesi and the Trevisini and Gabrielli palaces
              'w108130577': 'palace', 'w460587714': 'palace', 'w463657707': 'palace', 'w463964411': 'palace',
              'w263964673': 'palace', 'w464759235': 'palace'},
        street_clear=2.2,
        steps=True,
        lap_time=(40, 80),             # the old town is small
        lap_length=(800, 2400),
        ring_span=0.5,                 # loops' anchors this much closer together than in Ljubljana
        searches=6,                    # random searches at once: few loops work out among lanes this dense
        hairpin=13,                    # no loop comes back this close to where it was moments ago: the game would
                                       # take a tank there to be past its next gate
        side_dist=8,                  # lanes run closer to each other
    ),
}


def pick():
    """the map named by --map on the command line"""
    name = sys.argv[sys.argv.index('--map') + 1] if '--map' in sys.argv else 'ljubljana'
    if name not in MAPS:
        sys.exit(f'unknown map {name}: one of {", ".join(MAPS)}')
    return MAPS[name]
