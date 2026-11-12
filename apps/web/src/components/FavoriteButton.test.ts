import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import FavoriteButton from './FavoriteButton.svelte';

beforeEach(() => {
  localStorage.clear();
});

describe('FavoriteButton', () => {
  it('toggles aria-pressed and its label, and persists the favorite', async () => {
    render(FavoriteButton, { slug: 'jwt', labelAdd: 'Add JWT to favorites', labelRemove: 'Remove JWT from favorites' });
    const button = screen.getByRole('button', { name: 'Add JWT to favorites' });
    expect(button.getAttribute('aria-pressed')).toBe('false');

    await fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Remove JWT from favorites');
    expect(localStorage.getItem('tooly:favorites')).toBe('["jwt"]');

    await fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });
});
