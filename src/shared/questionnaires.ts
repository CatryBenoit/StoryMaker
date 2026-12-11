// Questionnaires guidés par type de fiche, et modèles de systèmes du monde.

export interface Question {
  id: string
  text: string
}

const q = (typeId: string, texts: string[]): Question[] => texts.map((text, i) => ({ id: `${typeId}-${i + 1}`, text }))

export const DEFAULT_QUESTIONS: Record<string, Question[]> = {
  character: q('character', [
    'Que veut ce personnage plus que tout ?',
    'De quoi a-t-il le plus peur ?',
    'Quel mensonge se raconte-t-il sur lui-même ?',
    'Quel est son plus beau souvenir ? Le pire ?',
    'Comment réagit-il quand on lui manque de respect ?',
    'Qui compte le plus pour lui, et le sait-il ?',
    'Que fait-il de ses mains quand il est nerveux ?',
    'Qu’est-ce qui pourrait le faire changer d’avis sur tout ?'
  ]),
  place: q('place', [
    'Que sent-on en arrivant ici ?',
    'Qui détient réellement le pouvoir dans ce lieu ?',
    'Qu’est-ce qui rend ce lieu dangereux ?',
    'Que mange-t-on, et d’où vient la nourriture ?',
    'Quelle légende raconte-t-on sur ce lieu ?',
    'Qu’est-ce qui a changé ici depuis une génération ?'
  ]),
  faction: q('faction', [
    'Comment devient-on membre ? Comment en sort-on ?',
    'Qui sont ses ennemis, et pourquoi ?',
    'D’où vient son argent ?',
    'Quelle règle interne est souvent enfreinte ?',
    'Quel symbole ou signe de reconnaissance utilise-t-elle ?',
    'Que se passerait-il si son chef disparaissait demain ?'
  ]),
  religion: q('religion', [
    'Comment ce peuple enterre-t-il ses morts ?',
    'Que promet la religion à ses fidèles ?',
    'Qu’est-ce qui est considéré comme un péché grave ?',
    'Quelle fête est la plus importante, et comment la célèbre-t-on ?',
    'Comment traite-t-on les hérétiques ?',
    'Les dieux répondent-ils vraiment ?'
  ]),
  creature: q('creature', [
    'Que mange-t-elle, et qui la mange ?',
    'Comment les habitants s’en protègent-ils ?',
    'À quoi sert-elle (viande, cuir, magie, compagnie) ?',
    'Quelles histoires les enfants racontent-ils à son sujet ?',
    'Comment se reproduit-elle ?'
  ]),
  item: q('item', [
    'Qui l’a fabriqué, et pourquoi ?',
    'Qui le cherche aujourd’hui ?',
    'Quel prix faut-il payer pour l’utiliser ?',
    'Comment pourrait-on le détruire ?'
  ]),
  language: q('language', [
    'Qui parle cette langue, et où ?',
    'Quels mots n’existent que dans cette langue ?',
    'Comment dit-on « bonjour » et « adieu » ?',
    'Comment s’écrit-elle, et qui sait la lire ?',
    'Quelles insultes sont les plus graves ?'
  ]),
  event: q('event', [
    'Qu’est-ce qui l’a déclenché ?',
    'Qui en a profité ? Qui en a souffert ?',
    'Comment s’en souvient-on aujourd’hui ?',
    'Qu’est-ce que les livres d’histoire oublient de dire ?'
  ]),
  system: q('system', [
    'Qui a découvert ou inventé ce système ?',
    'Qui en est exclu, et pourquoi ?',
    'Qu’est-ce qui se passe quand on en abuse ?',
    'Comment le système a-t-il changé la société ?',
    'Quel est son plus grand secret ?'
  ])
}

export interface SystemTemplate {
  domain: 'Magie' | 'Technologie' | 'Économie' | 'Politique'
  icon: string
  description: string
  /** Questions guides par champ du type « Système du monde ». */
  prompts: Record<'sources' | 'rules' | 'limits' | 'costs' | 'exceptions', string[]>
}

export const SYSTEM_TEMPLATES: SystemTemplate[] = [
  {
    domain: 'Magie',
    icon: '✨',
    description: 'D’où vient le pouvoir, qui peut l’utiliser et ce qu’il coûte.',
    prompts: {
      sources: ['D’où vient l’énergie magique ?', 'Est-elle innée, apprise, donnée par une entité ?'],
      rules: ['Que peut-on faire avec ? Que ne peut-on pas faire ?', 'Faut-il des mots, des gestes, des objets ?'],
      limits: ['Quelle est la portée, la durée, la quantité maximale ?', 'Qu’est-ce qui bloque la magie ?'],
      costs: ['Que perd le magicien : fatigue, souvenirs, années de vie ?', 'Quel prix social paie-t-il ?'],
      exceptions: ['Qui contourne les règles, et comment ?', 'Quels phénomènes restent inexpliqués ?']
    }
  },
  {
    domain: 'Technologie',
    icon: '⚙️',
    description: 'Niveau technique, énergie, diffusion et effets secondaires.',
    prompts: {
      sources: ['Quelle énergie fait tourner le monde (vent, vapeur, cristaux…) ?', 'Qui maîtrise sa production ?'],
      rules: ['Quelles inventions existent ? Lesquelles sont inconnues ?', 'Comment le savoir se transmet-il ?'],
      limits: ['Qu’est-ce qui freine le progrès (ressources, interdits, guerre) ?'],
      costs: ['Quelle pollution, quels accidents, quels métiers disparus ?'],
      exceptions: ['Existe-t-il des technologies perdues ou interdites ?']
    }
  },
  {
    domain: 'Économie',
    icon: '💰',
    description: 'Monnaie, ressources rares, échanges et inégalités.',
    prompts: {
      sources: ['Quelles ressources font la richesse ?', 'Quelle monnaie utilise-t-on ?'],
      rules: ['Qui fixe les prix ? Comment fonctionnent les dettes ?', 'Quelles routes commerciales comptent ?'],
      limits: ['Que ne peut-on pas acheter ?', 'Quelles pénuries menacent ?'],
      costs: ['Qui travaille pour que les autres s’enrichissent ?'],
      exceptions: ['Quels marchés noirs existent ?']
    }
  },
  {
    domain: 'Politique',
    icon: '🏛️',
    description: 'Qui gouverne, comment, et avec quelle légitimité.',
    prompts: {
      sources: ['D’où vient la légitimité du pouvoir (sang, vote, dieux, force) ?'],
      rules: ['Comment les lois sont-elles faites et appliquées ?', 'Comment se transmet le pouvoir ?'],
      limits: ['Qu’est-ce qui empêche le dirigeant de tout faire ?'],
      costs: ['Qui est exclu du pouvoir ? Que coûte la rébellion ?'],
      exceptions: ['Quelles régions ou quels groupes échappent à l’autorité ?']
    }
  }
]

/** Questions à poser pour un type : liste personnalisée si elle existe, sinon celle fournie. */
export function questionsFor(typeId: string | null, custom: Record<string, Question[]>): Question[] {
  if (!typeId) return []
  return custom[typeId] ?? DEFAULT_QUESTIONS[typeId] ?? []
}
