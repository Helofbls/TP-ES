import '@testing-library/jest-dom';
jest.setTimeout(15000);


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