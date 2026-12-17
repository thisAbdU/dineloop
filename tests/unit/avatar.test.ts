import { describe, expect, it } from 'vitest';
import { initialsFor } from '@/components/avatar';

describe('avatar initials', () => {
  it('takes the first letter of the first two words', () => {
    expect(initialsFor('Bella Casa manager')).toBe('BC');
    expect(initialsFor('Mary')).toBe('M');
  });

  it('leaves the case alone for a script that has none', () => {
    expect(initialsFor('مريم عثمان')).toBe('مع');
  });

  it('survives extra whitespace and renders something for an empty name', () => {
    expect(initialsFor('  Mary   Osman  ')).toBe('MO');
    expect(initialsFor('   ')).toBe('·');
  });

  it('does not cut a character in half outside the BMP', () => {
    // Naive name[0] would return a lone surrogate and render a replacement box.
    expect(initialsFor('𐌀lpha')).toBe('𐌀'.toUpperCase());
    expect(Array.from(initialsFor('𐌀lpha'))).toHaveLength(1);
  });
});
