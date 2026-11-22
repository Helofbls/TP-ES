import '@testing-library/jest-dom';

jest.mock(
  '@radix-ui/primitive/is-development',
  () => ({
    __esModule: true,
    default: false,
    isDevelopment: false,
  }),
  { virtual: true }
);

global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};