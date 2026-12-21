import { Brush, Camera, ScanFace, type LucideIcon } from 'lucide-react'
import { useApp } from '@/store/app'

/** Starter prompts for the home page's "适用场景" entries; "……" marks the part the user is expected to fill in. */
export interface Scene {
  key: string
  label: string
  hint: string
  prompt: string
  /** applied together with `prompt`; cleared when a scene has none */
  negativePrompt?: string
  /** illustration shown on the home page card, relative to the site root */
  image?: string
  imageAlt?: string
  /** false = a text-to-image starter: it needs no input picture */
  needsImage?: boolean
}

/**
 * Put a scene's prompt into the creation form and say what to do next (the toast text).
 * A text-to-image scene detaches any picture that is still selected, otherwise it would run as an edit.
 */
export function applyScene(sc: Scene): string {
  const st = useApp.getState()
  st.setDraft({ prompt: sc.prompt, negativePrompt: sc.negativePrompt ?? '' })
  const fill = sc.prompt.includes('……') ? '，请补全“……”' : ''
  if (sc.needsImage === false) {
    st.setUploadId(null)
    return `已填入「${sc.label}」提示词模板${fill}，无需上传图片`
  }
  return `已填入「${sc.label}」提示词${fill}，请上传图片`
}

export const SCENE_ICONS: Record<string, LucideIcon> = {
  't2i-art': Brush,
  't2i-photo': Camera,
  'studio-portrait': ScanFace,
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
    key: 'studio-portrait',
    label: '自拍转棚拍肖像',
    hint: '将自拍照转化为专业摄影棚质感的肖像照，保留本人五官与肤色',
    image: '/scenes/studio-portrait.webp',
    imageAlt: '同一人的自拍照与生成的摄影棚肖像对比',
    prompt: `Using the uploaded image as an identity reference, generate a professional studio portrait of the exact same person. Strictly preserve the person's facial structure, skin tone, and authentic identity without any unrealistic beautification.
Outfit & Styling: Dress the person in a tailored, high-quality dark suit jacket over a crisp white shirt, with a modern and professional look.
Background: Place the subject against a seamless, solid dark grey studio backdrop with no textures or distractions.
Lighting: Apply a professional studio lighting setup, featuring a soft main light from the front-left and a subtle rim light to separate the subject from the background. Ensure balanced shadows and natural skin highlights.
Composition & Quality: Chest-up composition, centered subject, sharp focus on the eyes. Professional editorial photography, 8k resolution, photorealistic texture, retaining natural skin pores and detailed hair strands, shot on 85mm lens.`,
    negativePrompt:
      'cartoon, illustration, 3d render, plastic skin, over-smoothed, airbrushed, distorted facial features, different person, messy background, harsh shadows, over-saturated, text, watermark',
  },
]
