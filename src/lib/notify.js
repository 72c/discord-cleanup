// A tiny registry so shared logic can raise toasts and confirmations without
// importing the panel's UI (which would make lib depend on its own consumer).

let impl = {
  toast: () => () => {},
  confirm: async () => true,
};

export function registerNotify(next) {
  impl = { ...impl, ...next };
}

export const toast = (...args) => impl.toast(...args);
export const confirm = (...args) => impl.confirm(...args);
