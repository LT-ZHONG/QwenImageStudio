import { Brush, Camera, Image as ImageIcon, Package, Palette, PenLine, Share2, type LucideIcon } from 'lucide-react'
import { useApp } from '@/store/app'

/** Starter prompts for the home page's "适用场景" entries; "……" marks the part the user is expected to fill in. */
export interface Scene {
  key: string
  label: string
  hint: string
  prompt: string
  /** false = a text-to-image starter: it needs no input picture */
  needsImage?: boolean
}

/**
 * Put a scene's template into the creation form and say what to do next (the toast text).
 * A text-to-image scene detaches any picture that is still selected, otherwise it would run as an edit.
 */
export function applyScene(sc: Scene): string {
  const st = useApp.getState()
  st.setDraft({ prompt: sc.prompt })
  if (sc.needsImage === false) {
    st.setUploadId(null)
    return `已填入「${sc.label}」提示词模板，请补全“……”，无需上传图片`
  }
  return `已填入「${sc.label}」提示词模板，请上传图片并补全“……”`
}

export const SCENE_ICONS: Record<string, LucideIcon> = {
  't2i-art': Brush,
  't2i-photo': Camera,
  edit: ImageIcon,
  blog: PenLine,
  social: Share2,
  concept: Palette,
  mockup: Package,
}

export const SCENES: Scene[] = [
  {
    key: 't2i-art',
    label: '文字生成插画',
    hint: '没有素材，直接描述画面',
    prompt: '一幅……风格的插画：画面主体是……，背景是……，色彩……，光影柔和，细节丰富，高清。',
    needsImage: false,
  },
  {
    key: 't2i-photo',
    label: '文字生成写实照片',
    hint: '描述场景，生成摄影质感的图',
    prompt: '一张写实摄影风格的照片：……，自然光线，浅景深，真实的材质质感，画面干净，高清细节。',
    needsImage: false,
  },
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
