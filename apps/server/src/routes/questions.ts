// Questions (ADR 0008, named ones ADR 0019), ideas (spec §3) and a kid's "I'm making or buying something" (slice 4.6c).
// Who may ask, answer, note, remove or see is questions/questions.ts's, ideas/ideas.ts's and kids/kid-gifts.ts's; what
// comes back is the view layer's, for the request's person, and names no asker but a named question's, to those who
// answer for its person (`readsAsker`).
import type { Data } from '../data';
import type { Router } from '../router';
import { bool, newWish, object, oneOf, text, WISH_FIELDS } from '../validate';

const ANSWER_TO = ['asker', 'givers'] as const;

export function questionRoutes(api: Router, data: Data) {
  api.post('/people/:personId/questions', (r, res) => {
    // `named` (slice 5.6): the asker signs it, and it is delivered at once
    const b = object(r.body, ['text', 'named']);
    const q = data.questions.ask(r, r.params.personId, text(b, 'text', 200, { required: true })!, bool(b, 'named') ?? false);
    res.created();
    return data.view(r).question(q);
  });

  api.delete('/questions/:questionId', (r) => data.questions.remove(r, r.params.questionId));

  // `to` (slice 5.6): whom a named question's answer is for, only its asker (the default) or everyone giving
  api.post('/questions/:questionId/answer', (r) => {
    const b = object(r.body, ['text', 'to']);
    return data.questions.answer(r, r.params.questionId, text(b, 'text', 500, { required: true })!, oneOf(b, 'to', ANSWER_TO));
  });

  // Its answerers, or an admin, change an answer's words or whom it is for, or delete it (slice 5.6, audited)
  api.patch('/questions/:questionId/answer', (r) => {
    const b = object(r.body, ['text', 'to']);
    const words = text(b, 'text', 500);
    const to = oneOf(b, 'to', ANSWER_TO);
    if (words === undefined && to === undefined) text(b, 'text', 500, { required: true });
    return data.questions.editAnswer(r, r.params.questionId, { text: words, to });
  });

  api.delete('/questions/:questionId/answer', (r) => data.questions.removeAnswer(r, r.params.questionId));

  api.post('/questions/:questionId/decline', (r) => data.questions.decline(r, r.params.questionId));

  api.post('/questions/:questionId/wish', (r, res) => {
    const wishId = data.questions.withWish(r, r.params.questionId, newWish(object(r.body, WISH_FIELDS)));
    res.created();
    return data.view(r).wish(wishId);
  });

  api.post('/people/:personId/ideas', (r, res) => {
    const id = data.ideas.add(r, r.params.personId, text(object(r.body, ['text']), 'text', 200, { required: true })!);
    res.created();
    return data.view(r).idea(id);
  });

  api.delete('/ideas/:ideaId', (r) => data.ideas.remove(r, r.params.ideaId));

  api.post('/people/:personId/kid-gifts', (r, res) => {
    const id = data.kidGifts.add(r, r.params.personId, text(object(r.body, ['text']), 'text', 200, { required: true })!);
    res.created();
    return data.view(r).kidGift(id);
  });

  api.delete('/kid-gifts/:kidGiftId', (r) => data.kidGifts.remove(r, r.params.kidGiftId));
}
