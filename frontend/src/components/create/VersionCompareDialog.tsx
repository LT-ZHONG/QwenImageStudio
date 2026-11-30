import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { CompareSlider } from './CompareSlider'

export interface VersionSide {
  label: string
  url: string
  width: number
  height: number
}

export function VersionCompareDialog({
  pair,
  onClose,
}: {
  pair: { a: VersionSide; b: VersionSide } | null
  onClose: () => void
}) {
  return (
    <Dialog open={!!pair} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[96dvh] w-[min(56rem,96vw)] max-w-none flex-col gap-3 p-4 sm:max-w-none"
      >
        <DialogTitle className="flex items-center justify-between text-base">
          版本对比{pair && `：${pair.a.label} ↔ ${pair.b.label}`}
          <Button size="icon" variant="ghost" onClick={onClose} aria-label="关闭">
            <X />
          </Button>
        </DialogTitle>
        <DialogDescription className="sr-only">拖动中间的滑块对比两个版本</DialogDescription>
        {pair && (
          <div className="flex min-h-0 justify-center overflow-hidden rounded-lg bg-muted/30">
            <CompareSlider
              before={pair.a.url}
              after={pair.b.url}
              aspect={pair.b.width / pair.b.height}
              maxHeight="72dvh"
              beforeLabel={pair.a.label}
              afterLabel={pair.b.label}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
