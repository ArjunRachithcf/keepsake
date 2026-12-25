// A wish's picture in the lists and in the form: the letter without one, and which ways to a picture each person has.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PictureField, WishPicture } from '../src/picture';

const field = (p: Partial<Parameters<typeof PictureField>[0]>) => renderToStaticMarkup(createElement(PictureField, { chosen: undefined, onChoose: () => undefined, letter: 'K', canOwn: true, ...p }));
describe('a wish\'s picture', () => {
  it('its first letter when it has none; an empty place, not a letter, while one is on its way', () => {
    const row = (picture: string | null) => renderToStaticMarkup(createElement(WishPicture, { wish: { id: 'w', name: ' élan', picture } }));
    expect(row(null)).toMatch(/is-blank.*>É</);
    expect(row('x')).not.toMatch(/is-blank|É/);
  });
  it('a kid without leave is offered the shop\'s only, and nothing where there is no link', () => {
    expect(field({})).toContain('Add your own photo');
    expect(field({ canOwn: false })).toBe('');
    const shop = field({ canOwn: false, fromShop: async () => ({ image: '' }) });
    expect(shop).toContain('Get the picture');
    expect(shop).not.toContain('own photo');
  });
  it('a chosen one shows, and can be taken off; taken off, the ways are back', () => {
    expect(field({ chosen: { image: 'data:image/jpeg;base64,AA' } })).toMatch(/<img src="data:image\/jpeg;base64,AA".*Take it off.*Another photo/);
    expect(field({ chosen: null, wish: { id: 'w', picture: 'x' } })).toContain('Add your own photo');
  });
});
