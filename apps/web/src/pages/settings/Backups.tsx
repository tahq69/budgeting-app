import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, History, Plus, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, upload, type BackupInfo } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ErrorAlert } from '../../components/ErrorAlert'
import { dateFormatter } from '../../format'
import { SettingsPage } from './SettingsPage'

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** After a restore everything in memory is stale (even the signed-in user): start the app afresh. */
function reloadApp() {
  window.location.replace(document.baseURI)
}

export function BackupsSettings() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const backups = useQuery({ queryKey: ['backups'], queryFn: () => api.get<BackupInfo[]>('/backups') })
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const create = useMutation({
    mutationFn: () => api.post<BackupInfo>('/backups', {}),
    onSuccess: () => {
      toast.success(t('backups.created'))
      void qc.invalidateQueries({ queryKey: ['backups'] })
    },
  })
  const restore = useMutation({
    mutationFn: (source: string | File) => {
      if (typeof source === 'string') return api.post(`/backups/${source}/restore`, {})
      const form = new FormData()
      form.append('file', source)
      return upload('/backups/restore', form)
    },
    onSuccess: () => {
      toast.success(t('backups.restored'))
      setTimeout(reloadApp, 800)
    },
  })
  const when = (iso: string) =>
    dateFormatter('dateTime', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

  return (
    <SettingsPage section="backups">
      <ErrorAlert error={backups.error ?? create.error ?? restore.error} />
      <Card>
        <CardHeader>
          <CardTitle>{t('backups.listTitle')}</CardTitle>
          <CardDescription>{t('backups.listHint')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Button onClick={() => create.mutate()} disabled={create.isPending}><Plus /> {t('backups.create')}</Button>
          {backups.data?.length === 0 && <p className="text-muted-foreground text-sm">{t('backups.none')}</p>}
          {!!backups.data?.length && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('backups.when')}</TableHead>
                    <TableHead>{t('backups.kind')}</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">{t('backups.size')}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {backups.data.map((b) => (
                    <TableRow key={b.name}>
                      <TableCell className="whitespace-normal sm:whitespace-nowrap">{when(b.created_at)}</TableCell>
                      <TableCell>
                        <Badge variant={b.reason === 'pre-restore' ? 'outline' : 'secondary'}>
                          {t(`backups.reasons.${b.reason}`, { defaultValue: b.reason })}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground hidden text-right tabular-nums sm:table-cell">{formatSize(b.size_bytes)}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button variant="ghost" size="icon-sm" asChild aria-label={t('backups.download')} title={t('backups.download')}>
                          <a href={`api/backups/${b.name}`} download={b.name}><Download /></a>
                        </Button>
                        <ConfirmDialog
                          trigger={
                            <Button variant="ghost" size="icon-sm" aria-label={t('backups.restore')} title={t('backups.restore')}>
                              <History />
                            </Button>
                          }
                          title={t('backups.restoreTitle', { when: when(b.created_at) })}
                          description={t('backups.restoreHint')}
                          confirmLabel={t('backups.restore')}
                          onConfirm={() => restore.mutate(b.name)} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('backups.uploadTitle')}</CardTitle>
          <CardDescription>{t('backups.uploadHint')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept=".db,.sqlite,.sqlite3,application/octet-stream" className="hidden"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }} />
          <Button variant="outline" onClick={() => fileRef.current?.click()}><Upload /> {t('backups.chooseFile')}</Button>
          {file && <span className="text-sm">{file.name} · {formatSize(file.size)}</span>}
          {file && (
            <ConfirmDialog
              trigger={<Button disabled={restore.isPending}>{t('backups.restore')}</Button>}
              title={t('backups.restoreFileTitle', { name: file.name })}
              description={t('backups.restoreHint')}
              confirmLabel={t('backups.restore')}
              onConfirm={() => restore.mutate(file)} />
          )}
        </CardContent>
      </Card>
    </SettingsPage>
  )
}
