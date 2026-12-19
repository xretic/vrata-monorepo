// SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Alert, Button, buttonClasses, Input, VrataMark } from './index.js';

describe('Button', () => {
  it('is type="button" unless told otherwise, so it never submits a form by accident', () => {
    expect(renderToStaticMarkup(<Button>Go</Button>)).toContain('type="button"');
    expect(renderToStaticMarkup(<Button type="submit">Go</Button>)).toContain('type="submit"');
  });

  it('appends a caller class to the variant classes', () => {
    const classes = buttonClasses({ variant: 'secondary', className: 'mt-4' });
    expect(classes).toContain('border-border');
    expect(classes.endsWith('mt-4')).toBe(true);
  });
});

describe('Alert', () => {
  it('announces danger at once and the other tones politely', () => {
    expect(renderToStaticMarkup(<Alert tone="danger">x</Alert>)).toContain('role="alert"');
    expect(renderToStaticMarkup(<Alert tone="info">x</Alert>)).toContain('role="status"');
  });
});

describe('Input', () => {
  it('keeps the invalid state in aria-invalid, which also drives the red border', () => {
    const html = renderToStaticMarkup(<Input aria-invalid />);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-invalid:border-danger');
  });
});

describe('VrataMark', () => {
  it('is hidden from screen readers unless it has a label', () => {
    expect(renderToStaticMarkup(<VrataMark />)).toContain('aria-hidden="true"');
    const named = renderToStaticMarkup(<VrataMark aria-label="Vrata" />);
    expect(named).toContain('role="img"');
    expect(named).not.toContain('aria-hidden');
  });
});
