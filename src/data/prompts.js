export const CURATED_PROMPTS = {
  en: [
    'A penguin robbing a bank with a baguette',
    'A T-Rex trying to make its bed',
    'Grandma winning a skateboard competition',
    'An alien ordering a cheeseburger at a drive-thru',
    'A cat running for President',
    'A giraffe struggling to wear a scarf',
    'Santa Claus stuck in a tiny chimney',
    'A pirate scared of a rubber duck',
    'An octopus juggling flaming bowling pins',
    'A wizard accidentally turning his hat into a frog',
    'A dog driving a monster truck',
    'A banana slipping on a human',
    'A vampire afraid of garlic bread',
    'A mermaid working as a barista',
    'A ninja trying to eat crunchy nachos quietly',
    'A bear riding a tiny unicycle',
    'A ghost failing to scare a toddler',
    'A knight fighting a giant angry goose',
    'A sloth winning the Olympic 100m dash',
    'A shark wearing floaties in a kiddie pool',
    'A robot falling in love with a toaster',
    'A pigeon stealing an entire pizza',
    'A llama getting a fancy haircut',
    'A cow abducting a UFO',
    'A snowman sunbathing on a tropical beach',
    'A frog riding a flying broomstick',
    'A raccoon DJing at a rave',
    'A yeti taking a mirror selfie',
    'A goldfish escaping in a submarine',
    'A chef fighting a giant spaghetti monster',
    'A unicorn stuck in traffic',
    'A squirrel lifting weights at the gym',
    'A dinosaur failing a driving test',
    'A flamingo playing the saxophone',
    'A detective interviewing a suspicious pineapple',
    'A koala skydiving with an umbrella',
    'A werewolf getting a manicure',
    'A cactus desperately wanting a hug',
    'A mouse lifting a whole wedge of cheese like a trophy',
    'A superhero whose only power is making toast',
    'A crab pinching a giant robot toe',
    'An astronaut walking a space dog on the moon',
    'A skeleton drinking milk and it falling straight through',
    'A hamster piloting a giant mech suit',
    'A duck wearing a tiny business suit at a meeting',
    'A dragon trying to blow out birthday candles',
    'A hippo doing ballet on tiptoes',
    'A taco riding a rollercoaster',
    'A frog king sitting on a lily pad throne',
    'A bee wearing sunglasses and flexing',
  ],
  fr: [
    'Un pingouin qui braque une banque avec une baguette',
    'Un T-Rex qui essaie de faire son lit',
    'Mamie qui gagne une compétition de skateboard',
    'Un extraterrestre au drive-thru qui commande un burger',
    'Un chat candidat à la présidence',
    'Une girafe qui galère à mettre une écharpe',
    'Le Père Noël coincé dans une minuscule cheminée',
    'Un pirate terrorisé par un canard en plastique',
    'Une pieuvre qui jongle avec des quilles en feu',
    'Un sorcier qui transforme son chapeau en grenouille',
    'Un chien au volant d’un monster truck',
    'Une banane qui glisse sur un humain',
    'Un vampire terrifié par du pain à l’ail',
    'Une sirène qui travaille comme barista',
    'Un ninja qui essaie de manger des chips sans bruit',
    'Un ours sur un tout petit monocycle',
    'Un fantôme qui n’arrive pas à faire peur à un bébé',
    'Un chevalier contre une oie géante furieuse',
    'Un paresseux qui gagne le 100 mètres olympique',
    'Un requin avec des brassards dans une pataugeoire',
    'Un robot amoureux d’un grille-pain',
    'Un pigeon qui vole une pizza entière',
    'Un lama chez le coiffeur pour une coupe stylée',
    'Une vache qui kidnappe une soucoupe volante',
    'Un bonhomme de neige qui bronze à la plage',
    'Une grenouille sur un balai volant',
    'Un raton laveur DJ en boîte de nuit',
    'Un yéti qui prend un selfie devant le miroir',
    'Un poisson rouge qui s’évade en sous-marin',
    'Un chef cuisinier contre un monstre de spaghettis',
    'Une licorne coincée dans les embouteillages',
    'Un écureuil qui fait de la muscu à la salle',
    'Un dinosaure qui rate son permis de conduire',
    'Un flamant rose qui joue du saxophone',
    'Un détective qui interroge un ananas suspect',
    'Un koala qui saute en parachute avec un parapluie',
    'Un loup-garou qui se fait faire une manucure',
    'Un cactus qui veut désespérément un câlin',
    'Un super-héros dont le seul pouvoir est de faire des toasts',
    'Un astronaute qui promène son chien sur la Lune',
    'Un squelette qui boit du lait et tout passe à travers',
    'Un hamster qui pilote un robot géant',
    'Un canard en costard-cravate en réunion',
    'Un dragon qui essaie de souffler ses bougies',
    'Un hippopotame qui fait du ballet sur la pointe des pieds',
    'Un taco sur des montagnes russes',
    'Une grenouille roi sur un trône de nénuphar',
    'Une abeille avec des lunettes de soleil qui montre ses muscles',
    'Un escargot avec un réacteur sur sa coquille',
    'Un mouton qui tond la pelouse avec une tondeuse',
  ],
};

export function getRandomPrompt(lang = 'en', exclude = []) {
  const list = CURATED_PROMPTS[lang] || CURATED_PROMPTS.en;
  const excludeSet = new Set(exclude);
  const available = list.filter((p) => !excludeSet.has(p));
  const pool = available.length > 0 ? available : list;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function pickUniquePrompts(count, lang = 'en') {
  const list = [...(CURATED_PROMPTS[lang] || CURATED_PROMPTS.en)];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  const result = [];
  for (let i = 0; i < count; i++) {
    result.push(list[i % list.length]);
  }
  return result;
}
