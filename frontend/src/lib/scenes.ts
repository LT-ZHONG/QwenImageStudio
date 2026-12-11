import { Image as ImageIcon, Package, Palette, PenLine, Share2, type LucideIcon } from 'lucide-react'

/** Starter prompts for the home page's "适用场景" entries; "……" marks the part the user is expected to fill in. */
export interface Scene {
  key: string
  label: string
  hint: string
  prompt: string
}

export const SCENE_ICONS: Record<string, LucideIcon> = {
  edit: ImageIcon,
  blog: PenLine,
  social: Share2,
  concept: Palette,
  mockup: Package,
}

export const SCENES: Scene[] = [
  {
    key: 'edit',
    label: '图片编辑',
    hint: '修改局部内容',
    prompt: '把画面中的……修改为……，保持其余内容、构图、光照和整体风格不变。',
  },
  {
    key: 'blog',
    label: '博客配图',
    hint: '统一风格生成文章配图',
    prompt: '将这张图片调整为适合博客文章头图的风格：色调清爽统一、主体突出、留出适合放标题的空白区域，主题是……。',
  },
  {
    key: 'social',
    label: '社交帖子',
    hint: '更吸睛的社交平台配图',
    prompt: '将这张图片优化为适合社交媒体发布的风格：色彩明亮、对比鲜明、主体醒目，氛围是……，保持主体不变。',
  },
  {
    key: 'concept',
    label: '概念艺术',
    hint: '转成概念设定风格的草图',
    prompt: '将这张图片转换为概念艺术风格：富有想象力的场景设定、戏剧化的光影和丰富的细节，主题是……，保留原有构图。',
  },
  {
    key: 'mockup',
    label: '产品模型',
    hint: '把产品放进真实场景',
    prompt: '把图中的产品放进……场景中，作为产品展示图：自然的光照和阴影、真实的材质质感，保持产品外观、颜色和比例不变。',
  },
]
