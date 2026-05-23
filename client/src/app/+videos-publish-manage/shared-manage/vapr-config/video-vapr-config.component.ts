import { CommonModule } from '@angular/common'
import { Component, OnInit, inject } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { Notifier } from '@app/core'
import { GlobalIconComponent } from '@app/shared/shared-icons/global-icon.component'
import { ButtonComponent } from '../../../shared/shared-main/buttons/button.component'
import { VideoEdit } from '../common/video-edit.model'
import { VideoManageController } from '../video-manage-controller.service'
import { VaprConfigService, VaprPhrase, VaprSegment } from './vapr-config.service'

const SEGMENT_LABELS: Record<VaprSegment, string> = {
  name: $localize`Name`,
  description: $localize`Description`,
  tags: $localize`Tags`,
  captions: $localize`Captions`
}

const SEGMENTS: VaprSegment[] = [ 'name', 'description', 'tags', 'captions' ]

type SegmentView = {
  segment: VaprSegment
  label: string
  items: VaprPhrase[]
  collapsed: boolean
  addInput: string
}

@Component({
  selector: 'my-video-vapr-config',
  templateUrl: './video-vapr-config.component.html',
  styleUrls: [
    '../common/video-manage-page-common.scss',
    './video-vapr-config.component.scss'
  ],
  imports: [
    CommonModule,
    FormsModule,
    GlobalIconComponent,
    ButtonComponent
  ]
})
export class VideoVaprConfigComponent implements OnInit {
  private manageController = inject(VideoManageController)
  private vaprService = inject(VaprConfigService)
  private notifier = inject(Notifier)

  videoEdit: VideoEdit
  loading = true
  runningAction = false

  segments: SegmentView[] = []
  selected = new Set<number>()

  cacheSummary = ''
  hasCache = false

  ngOnInit () {
    const { videoEdit } = this.manageController.getStore()
    this.videoEdit = videoEdit
    this.load()
  }

  isLive () {
    return this.videoEdit.getVideoAttributes().isLive
  }

  get videoUuid () {
    return this.videoEdit.getVideoAttributes().uuid
  }

  load () {
    this.loading = true
    this.selected.clear()

    this.vaprService.getPhrases(this.videoUuid).subscribe({
      next: data => {
        this.segments = SEGMENTS.map(segment => {
          const items = data.phrases?.[segment] || []
          return {
            segment,
            label: SEGMENT_LABELS[segment],
            items,
            collapsed: items.length > 15 && (segment === 'description' || segment === 'captions'),
            addInput: ''
          }
        })

        const cache = data.cache
        if (cache) {
          this.hasCache = true
          const topAds = (cache.ads || []).slice(0, 5)
          this.cacheSummary = topAds
            .map(a => `${String(a['title'] || a['name'] || 'Product')} — score ${a['final_score'] ?? '?'}`)
            .join('\n')
        } else {
          this.hasCache = false
          this.cacheSummary = ''
        }

        this.loading = false
      },
      error: () => {
        this.loading = false
      }
    })
  }

  toggleSegment (seg: SegmentView) {
    seg.collapsed = !seg.collapsed
  }

  togglePhrase (id: number, checked: boolean) {
    if (checked) this.selected.add(id)
    else this.selected.delete(id)
  }

  isSelected (id: number) {
    return this.selected.has(id)
  }

  allSelectedInSegment (seg: SegmentView) {
    return seg.items.length > 0 && seg.items.every(i => this.selected.has(i.id))
  }

  toggleSelectAllSegment (seg: SegmentView, checked: boolean) {
    for (const item of seg.items) {
      if (checked) this.selected.add(item.id)
      else this.selected.delete(item.id)
    }
  }

  addPhrase (seg: SegmentView) {
    const phrase = seg.addInput.trim()
    if (!phrase) return

    this.vaprService.addPhrase(this.videoUuid, seg.segment, phrase).subscribe({
      next: () => {
        seg.addInput = ''
        this.notifier.info($localize`Phrase added. Ad cache cleared — use Re-run ad matching when ready.`)
        this.load()
      }
    })
  }

  runMatchOnly () {
    this.runRecompute(false, $localize`VAPR: ad matching complete (existing phrases kept).`)
  }

  runReextract () {
    this.runRecompute(true, $localize`VAPR: phrases re-extracted and ads recomputed.`)
  }

  private runRecompute (extract: boolean, successMsg: string) {
    this.runningAction = true
    this.vaprService.recompute(this.videoUuid, extract).subscribe({
      next: () => {
        this.notifier.success(successMsg)
        this.runningAction = false
        this.load()
      },
      error: () => {
        this.runningAction = false
      }
    })
  }

  deleteSelected () {
    const ids = [ ...this.selected ]
    if (!ids.length) {
      this.notifier.error($localize`Select phrases to delete.`)
      return
    }

    this.vaprService.bulkDeletePhrases(this.videoUuid, ids).subscribe({
      next: () => {
        this.notifier.success($localize`Deleted ${ids.length} phrase(s). Ad cache cleared — use Re-run ad matching when ready.`)
        this.load()
      }
    })
  }
}
