import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Label } from './ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Switch } from './ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';
import { apiFetch } from '../lib/api';
import {
  downloadImportErrorReport,
  downloadImportTemplate,
  guessColumnMapping,
  parseSpreadsheetFile,
  validateMappedStudents,
  type ColumnMapping,
  type ParsedSpreadsheet,
} from '../lib/excel';
import type { ClassItem } from '../types';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classes: ClassItem[];
  defaultClassId?: string;
}

interface ImportResponse {
  enrolledCount: number;
  invitedCount: number;
  skippedCount: number;
  errorCount: number;
  errors: Array<{ row: number; email: string; roll_number: string; message: string }>;
}

export function BulkImportDialog({ open, onOpenChange, classes, defaultClassId }: Props) {
  const queryClient = useQueryClient();
  const [selectedClassId, setSelectedClassId] = useState(defaultClassId || classes[0]?.id || '');
  const [parsed, setParsed] = useState<ParsedSpreadsheet | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({
    full_name: '',
    roll_number: '',
    email: '',
    registration_number: '',
  });
  const [sendInvites, setSendInvites] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportResponse | null>(null);

  const validation = useMemo(() => {
    if (!parsed) return { validRows: [], invalidRows: [] };
    return validateMappedStudents(parsed.rows, mapping);
  }, [parsed, mapping]);

  const importMutation = useMutation({
    mutationFn: () =>
      apiFetch<ImportResponse>('/api/students/bulk-import', {
        method: 'POST',
        body: JSON.stringify({
          class_id: selectedClassId,
          send_invites: sendInvites,
          students: validation.validRows.map((r) => ({
            full_name: r.full_name,
            roll_number: r.roll_number,
            email: r.email,
            registration_number: r.registration_number,
          })),
        }),
      }),
    onSuccess: (res) => {
      setImportSummary(res);
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast.success(
        `Import complete: ${res.enrolledCount} enrolled, ${res.invitedCount} invited.`
      );
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const result = await parseSpreadsheetFile(file);
      setParsed(result);
      setMapping(guessColumnMapping(result.headers));
      setImportSummary(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to read file.');
    }
  };

  const resetWizard = () => {
    setParsed(null);
    setImportSummary(null);
    setMapping({ full_name: '', roll_number: '', email: '', registration_number: '' });
  };

  const combinedErrors = [
    ...validation.invalidRows.map((r) => ({
      row: r.rowNumber,
      email: mapping.email ? r.raw[mapping.email] || '' : '',
      roll_number: mapping.roll_number ? r.raw[mapping.roll_number] || '' : '',
      message: r.errors.join('; '),
    })),
    ...(importSummary?.errors || []),
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if (!val) resetWizard();
        onOpenChange(val);
      }}
    >
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            Bulk Import Students (Excel / CSV)
          </DialogTitle>
          <DialogDescription>
            Upload .xlsx, .xls, or .csv files, map columns, review validation results, and enroll students without creating duplicate accounts.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Step 1: Class & Template */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1.5 flex-1">
              <Label>Target Class</Label>
              <Select value={selectedClassId} onValueChange={setSelectedClassId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a class" />
                </SelectTrigger>
                <SelectContent>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.class_code} · {c.subject_name} (Sec {c.section})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button type="button" variant="outline" onClick={downloadImportTemplate}>
              <Download className="h-4 w-4" />
              Download Excel Template
            </Button>
          </div>

          {/* Step 2: File Upload */}
          <div className="space-y-1.5">
            <Label htmlFor="bulk-file">Upload Spreadsheet (.xlsx, .xls, .csv)</Label>
            <label
              htmlFor="bulk-file"
              className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-secondary/40 px-4 py-6 text-center cursor-pointer hover:bg-secondary/70 transition-colors"
            >
              <Upload className="h-6 w-6 text-muted-foreground mb-2" />
              <span className="text-sm font-medium">
                {parsed ? parsed.fileName : 'Click to select Excel or CSV file'}
              </span>
              <span className="text-xs text-muted-foreground mt-1">
                Required columns: Student Name, Roll Number, Email
              </span>
              <input
                id="bulk-file"
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>

          {/* Step 3: Column Mapping */}
          {parsed && (
            <div className="space-y-3 border-t border-border pt-4">
              <p className="text-sm font-semibold">Column Mapping</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  { key: 'full_name' as const, label: 'Student Name *' },
                  { key: 'roll_number' as const, label: 'Roll Number *' },
                  { key: 'email' as const, label: 'Email *' },
                  { key: 'registration_number' as const, label: 'Reg. Number' },
                ].map((field) => (
                  <div key={field.key} className="space-y-1">
                    <Label className="text-xs">{field.label}</Label>
                    <Select
                      value={mapping[field.key] || '__none__'}
                      onValueChange={(val) =>
                        setMapping((prev) => ({
                          ...prev,
                          [field.key]: val === '__none__' ? '' : val,
                        }))
                      }
                    >
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue placeholder="Select column" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Not Mapped</SelectItem>
                        {parsed.headers.map((h) => (
                          <SelectItem key={h} value={h}>
                            {h}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2">
                <div className="flex items-center gap-4 text-xs">
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium tabular-nums">
                    {validation.validRows.length} valid rows
                  </span>
                  <span className="text-muted-foreground">·</span>
                  <span
                    className={`font-medium tabular-nums ${
                      validation.invalidRows.length > 0
                        ? 'text-destructive'
                        : 'text-muted-foreground'
                    }`}
                  >
                    {validation.invalidRows.length} invalid rows
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Switch
                    id="send-invites"
                    checked={sendInvites}
                    onCheckedChange={setSendInvites}
                  />
                  <Label htmlFor="send-invites" className="text-xs cursor-pointer">
                    Send Supabase email invites to unclaimed students
                  </Label>
                </div>
              </div>

              {/* Preview Table */}
              <div className="border border-border rounded-md max-h-56 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Row</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Roll No.</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Validation</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {validation.invalidRows.slice(0, 15).map((r) => (
                      <TableRow key={`err-${r.rowNumber}`} className="bg-destructive/5">
                        <TableCell className="font-mono text-xs">{r.rowNumber}</TableCell>
                        <TableCell className="text-xs">
                          {mapping.full_name ? r.raw[mapping.full_name] : '-'}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {mapping.roll_number ? r.raw[mapping.roll_number] : '-'}
                        </TableCell>
                        <TableCell className="text-xs">
                          {mapping.email ? r.raw[mapping.email] : '-'}
                        </TableCell>
                        <TableCell className="text-xs text-destructive">
                          {r.errors.join(', ')}
                        </TableCell>
                      </TableRow>
                    ))}
                    {validation.validRows.slice(0, 20).map((r) => (
                      <TableRow key={`ok-${r.rowNumber}`}>
                        <TableCell className="font-mono text-xs">{r.rowNumber}</TableCell>
                        <TableCell className="text-xs font-medium">{r.full_name}</TableCell>
                        <TableCell className="font-mono text-xs">{r.roll_number}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{r.email}</TableCell>
                        <TableCell className="text-xs text-emerald-600 dark:text-emerald-400">
                          Valid
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          {/* Import Summary */}
          {importSummary && (
            <div className="rounded-md border border-border bg-secondary/50 p-4 space-y-2 text-sm">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Import Summary
              </div>
              <p className="text-xs text-muted-foreground">
                Existing Accounts Enrolled: <strong className="text-foreground">{importSummary.enrolledCount}</strong> ·
                New Claimable Invitations: <strong className="text-foreground">{importSummary.invitedCount}</strong> ·
                Skipped / Errors: <strong className="text-foreground">{importSummary.errorCount}</strong>
              </p>
            </div>
          )}

          {combinedErrors.length > 0 && (
            <div className="flex items-center justify-between rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs">
              <span className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {combinedErrors.length} row(s) had validation or duplicate issues.
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => downloadImportErrorReport(combinedErrors)}
              >
                <Download className="h-3.5 w-3.5" />
                Download Error Report
              </Button>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            type="button"
            disabled={
              !selectedClassId ||
              validation.validRows.length === 0 ||
              importMutation.isPending
            }
            onClick={() => importMutation.mutate()}
          >
            {importMutation.isPending
              ? 'Importing...'
              : `Confirm Import (${validation.validRows.length} Valid)`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
