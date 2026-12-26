// French (ADR 0015, docs/i18n.md): "vous" for adults, "tu" for kids (the `@kid` keys); no sentence agrees in gender
// with a person; `{name, de}` elides before a vowel or an h ("d’Anne"). Typographic apostrophes (’). Ships with every
// slice: a key added in English is added here in the same change.
import type { Catalogue } from '../src/catalogue';
import type { Messages } from './en';

export const fr: Catalogue<Messages> = {
  code: 'fr', locale: 'fr-u-nu-latn', dir: 'ltr', name: 'Français', beta: false,
  messages: {
    'shell.skip': 'Aller à la page',
    'shell.home': 'Keepsake, mes souhaits',
    'shell.account': '{name}, votre compte',
    'shell.account@kid': '{name}, ton compte',
    'shell.noAnswer': 'Keepsake n’a pas répondu.',
    'tab.wishes': 'Souhaits',
    'tab.family': 'Famille',
    'tab.year': 'Année',
    'plus.wish': 'Ajouter un souhait',
    'plus.suggest': 'Suggérer un souhait',
    'plus.wishFor': 'Ajouter un souhait pour {name}',
    'plus.suggestFor': 'Suggérer un souhait pour {name}',

    'toast.undo': 'Annuler',
    'toast.see': 'Voir',
    'toast.added': 'Ajouté à la liste « {list} ».',
    'toast.addedAnyTime': 'Ajouté à vos souhaits pour toute occasion.',
    'toast.addedFor': 'Ajouté aux souhaits {name, de}.',
    'toast.suggested': 'Suggestion envoyée. {names} dit oui ou non.',
    'toast.profileSaved': 'Tailles et goûts enregistrés.',
    'toast.birthdaySaved': 'Anniversaire enregistré.',
    'toast.currencySaved': 'Devise enregistrée.',
    'toast.linkMade': 'Lien créé pour {label}.',
    'toast.addressMade': 'Nouvelle adresse créée pour {label}.',
    'toast.linkKept': 'Le lien pour {label} dure plus longtemps.',

    'textSize.title': 'Taille du texte',
    'textSize.default': 'Normale',
    'textSize.large': 'Grande',
    'textSize.larger': 'Plus grande',
    'textSize.foot': 'La taille des mots sur cet appareil. La taille du texte de votre navigateur s’applique aussi.',
    'textSize.foot@kid': 'La taille des mots sur cet appareil. La taille du texte de ton navigateur s’applique aussi.',

    'person.you': 'Vous',
    'person.you@kid': 'Toi',
    'person.someone': 'Quelqu’un',
    'role.admin': 'Admin',
    'role.adult': 'Adulte',
    'role.kid': 'Enfant',

    'format.on': 'le {date}',
    'format.dateTime': '{date} à {time}',
    'format.slot': 'de {from} à {to}',
    'format.since': 'depuis {month}',
    'format.ordinal': '{n, selectordinal, one {#er} other {#e}}',
  },
};
