// The demo keeps its database in memory, so file-system calls are no-ops.
const fs = {
  existsSync: () => false,
  mkdirSync: () => {},
  rmSync: () => {},
  readFileSync: () => '',
  writeFileSync: () => {},
};
export const { existsSync, mkdirSync, rmSync, readFileSync, writeFileSync } = fs;
export default fs;
