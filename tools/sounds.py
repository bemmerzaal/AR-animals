"""Maakt de geluiden in public/sound met ElevenLabs (tekst naar geluid, 10 credits per seconde).

Gebruik: ELEVENLABS_API_KEY=... python3 tools/sounds.py [naam ...]
Zonder namen maakt het script alleen wat nog ontbreekt. De sleutel hoort nooit in de repository.
"""
import json, os, subprocess, sys, tempfile, urllib.request
from concurrent.futures import ThreadPoolExecutor

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'sound')
REC = ', realistic wildlife documentary field recording, no music, no voices'
# naam: (seconden, invloed van de tekst, piekniveau in dB, bij een achtergrond de luidheid in LUFS, tekst)
SOUNDS = {
    'savanna': (30, .4, -27, 'African savanna ambience in late afternoon, steady cicadas and crickets, warm dry wind through tall grass, distant doves and small birds'),
    'reef': (30, .4, -27, 'Scuba diver point of view at a coral reef, bright continuous streams of small bubbles rising, crisp crackling of snapping shrimp everywhere, light water movement'),
    'polar': (30, .4, -27, 'Arctic sea ambience, cold steady wind over ice floes, small waves lapping against ice, occasional soft ice creaks'),
    'jungle': (30, .4, -27, 'Tropical rainforest ambience, waterfall in the distance, exotic birds calling, insects buzzing, tree frogs'),
    'winter': (30, .4, -30, 'Quiet snowy pine forest in winter, soft cold wind through the trees, creaking wood, a distant raven'),
    'rain': (30, .4, -24, 'Heavy tropical rain falling on big leaves in the jungle, steady downpour'),
    'blizzard': (28, .4, -23, 'Snowstorm in a forest, strong howling wind gusts, blowing snow'),
    'thunder': (8, .5, -3, 'One loud crack of thunder close by, followed by long rolling rumble'),
    'tiger': (5, .5, -5, 'A Bengal tiger giving a deep throaty growl that rises to a roar, close'),
    'gorilla': (6, .5, -6, 'A silverback gorilla giving deep belly grunts and rumbles, then a few low hoots, close'),
    'macaw': (4, .5, -9, 'Two scarlet macaws squawking loudly as they fly past in the rainforest'),
    'wolf': (8, .6, -6, 'A lone grey wolf howling, long rising and falling howl, echoing in a snowy forest'),
    'reindeer': (4, .5, -9, 'A reindeer giving low hoarse grunts, breathing in cold air'),
    'fox': (3, .5, -9, 'A red fox barking sharply a few times in winter'),
    'trot': (12, .5, -9, 'A small herd of reindeer running through soft deep snow, muffled fast hoofbeats and crunching snow'),
    'gallop': (14, .5, -5, 'Herd of zebras galloping hard on dry soil, continuous thundering hooves'),
    'zebra': (3, .5, -6, 'A zebra barking its alarm call, high pitched kwa-ha-ha braying'),
    'lion': (6, .5, -4, 'A male lion roaring, deep powerful roar followed by grunts, close'),
    'lioness': (3, .5, -8, 'A lioness giving a low menacing growl, close'),
    'elephant': (4, .5, -5, 'An African elephant trumpeting loudly once, close'),
    'rumble': (5, .5, -8, 'An elephant making a low deep contented rumble, then blowing air through its trunk'),
    'drink': (6, .5, -10, 'An elephant drinking at a waterhole, slurping water with its trunk and splashing'),
    'giraffe': (4, .5, -10, 'A giraffe snorting softly and breathing, then chewing leaves'),
    'gazelle': (2, .5, -9, 'A small antelope giving a short nasal snort alarm call'),
    'bear': (5, .5, -6, 'A polar bear growling and huffing, close'),
    'seal': (4, .5, -7, 'A harbor seal grunting and barking on the ice'),
    'orca': (6, .7, -7, 'Orca vocalizations recorded with a hydrophone, high pitched melodic whistles, squeals and creaky door calls, no blowhole, no breathing'),
    'blow': (3, .5, -7, 'A killer whale surfacing and exhaling, a strong burst of air and mist from the blowhole'),
    'wave': (6, .5, -4, 'A big wave building up and crashing over an ice floe, then water draining off'),
    'splash': (5, .5, -4, 'A huge whale landing in the sea after a jump, one massive splash, then water falling back'),
    'dolphin': (5, .5, -8, 'Dolphins underwater, playful whistles and fast echolocation clicks'),
    'shark': (5, .5, -6, 'Underwater whoosh of a very large fish rushing past fast, deep low rumble, school of fish scattering'),
    'swim': (6, .5, -12, 'Slow swishing of water as a sea turtle swims by, clear bubbles and light splashy water movement'),
}

def make(name):
    dur, infl, peak, text = SOUNDS[name]
    req = urllib.request.Request('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', method='POST',
        headers={'content-type': 'application/json', 'xi-api-key': os.environ.get('ELEVENLABS_API_KEY', 'proxy')},
        data=json.dumps({'text': text + REC, 'duration_seconds': dur, 'prompt_influence': infl, 'model_id': 'eleven_text_to_sound_v3'}).encode())
    with urllib.request.urlopen(req, timeout=170) as r:
        raw, cost = r.read(), int(r.headers.get('character-cost') or 0)
    with tempfile.NamedTemporaryFile(suffix='.mp3') as f:
        f.write(raw)
        f.flush()
        log = subprocess.run(['ffmpeg', '-hide_banner', '-i', f.name, '-af', 'volumedetect', '-f', 'null', '-'], capture_output=True, text=True).stderr
        now = float(log.split('max_volume:')[1].split('dB')[0])
        bed = peak < -20  # achtergrond en weer: stereo, op luidheid gebracht
        storm = name in ('rain', 'blizzard')
        fade = ['afade=t=in:d=0.01', f'areverse,afade=t=in:d={min(.6, dur / 5)},areverse']
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f.name, '-af', f'loudnorm=I={peak}:TP=-6:LRA=11,aresample=44100' + (f',afade=t=in:d=5,afade=t=out:st={dur - 7}:d=7' if storm else '') if bed else ','.join([f'volume={peak - now}dB', *fade]), '-map_metadata', '-1',
                        *(['-ac', '2', '-b:a', '96k'] if bed else ['-ac', '1', '-b:a', '64k']), os.path.join(OUT, name + '.mp3')], check=True)
    return name, cost

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    names = sys.argv[1:] or [n for n in SOUNDS if not os.path.exists(os.path.join(OUT, n + '.mp3'))]
    with ThreadPoolExecutor(3) as pool:
        total = 0
        for name, cost in pool.map(make, names):
            total += cost
            print(name, cost)
    print('credits', total)
