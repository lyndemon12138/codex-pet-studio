import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// vitest 配置：jsdom 环境（提供 document/Image/window/localStorage），
// 全局 setup 提供 canvas / IndexedDB mock。globals 开启便于直接使用 describe/it/expect。
// react 插件使 .test.tsx 中的 JSX 可正常转译（v1.3 新增 PetPicker/PetOverlay/App 测试）。
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
