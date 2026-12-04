import { AfterViewInit, Component, ElementRef, EventEmitter, HostListener, OnDestroy, OnInit, Output } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import * as _ from 'lodash-es';
import { ShellService } from '../../services/shell/shell.service';

/**
 * "Add New Shell" dialog — Angular counterpart of the content-editor shell-manage `<shell-create>`.
 * Renders the Shell category's create form (text / textarea / keywords, like shell-manage's DynamicForm)
 * and creates a Live shell.
 */
@Component({
  selector: 'lib-shell-create',
  templateUrl: './shell-create.component.html',
  styleUrls: ['./shell-create.component.scss']
})
export class ShellCreateComponent implements OnInit, AfterViewInit, OnDestroy {
  // the created shell, as a search-like record (search is indexed asynchronously, so it can't be fetched yet)
  @Output() created = new EventEmitter<any>();
  @Output() closed = new EventEmitter<void>();

  public sections: { name?: string, fields: any[] }[];
  public values: any = {};
  public errors: { [code: string]: string } = {};
  public touched: { [code: string]: boolean } = {};
  public keywordInput: { [code: string]: string } = {};
  public focusedField: string;
  public isLoading = true;
  public loadError: string;
  public submitError: string;
  public isSubmitting = false;
  private previousBodyOverflow: string;
  private onComponentDestroy$ = new Subject<void>();

  constructor(private shellService: ShellService, private elementRef: ElementRef) { }

  ngOnInit() {
    this.loadForm();
  }

  // the overlay is moved to <body> so no editor container (overflow, z-index) can clip or cover it
  ngAfterViewInit() {
    document.body.appendChild(this.elementRef.nativeElement);
    this.previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }

  loadForm() {
    this.isLoading = true;
    this.loadError = undefined;
    this.shellService.getCreateForm().pipe(takeUntil(this.onComponentDestroy$)).subscribe(sections => {
      this.isLoading = false;
      this.sections = _.filter(_.map(sections, section => ({
        name: section.name,
        fields: _.filter(section.fields, field => field.visible !== false)
      })), section => !_.isEmpty(section.fields));
      if (_.isEmpty(this.sections)) {
        this.sections = undefined;
        this.loadError = 'No create form is configured for the Shell category.';
        return;
      }
      this.values = {};
      _.forEach(this.allFields, field => this.values[field.code] = this.emptyValue(field));
      setTimeout(() => this.focusFirstField());
    }, err => {
      this.isLoading = false;
      this.loadError = this.errorMessage(err, 'Failed to load the shell form');
    });
  }

  get allFields(): any[] {
    return _.flatten(_.map(this.sections, 'fields'));
  }

  // ---- field helpers ----

  inputId(field) {
    return `shell-create-${field.code}`;
  }

  label(field) {
    return field.label || field.name || field.code;
  }

  isRequired(field) {
    return !!field.required || _.some(field.validations, { type: 'required' });
  }

  isDisabled(field) {
    return field.editable === false || this.isSubmitting;
  }

  isKeywords(field) {
    return field.inputType === 'keywords';
  }

  hasValue(field) {
    const value = this.values[field.code];
    return !this.isEmpty(value) || !!this.keywordInput[field.code];
  }

  // label floats into the outline when the field is focused or filled
  isFloating(field) {
    return this.focusedField === field.code || this.hasValue(field);
  }

  errorFor(field) {
    return this.touched[field.code] ? this.errors[field.code] : undefined;
  }

  placeholderFor(field) {
    if (this.focusedField !== field.code) {
      return '';
    }
    if (this.isKeywords(field)) {
      return _.isEmpty(this.values[field.code]) ? 'Type a keyword and press Enter or comma' : 'Add another keyword';
    }
    return field.placeholder || '';
  }

  focusInput(field) {
    const input = document.getElementById(this.inputId(field));
    if (input) {
      input.focus();
    }
  }

  private focusFirstField() {
    const first = _.find(this.allFields, field => !this.isDisabled(field));
    if (first) {
      this.focusInput(first);
    }
  }

  // ---- events ----

  onFocus(field) {
    this.focusedField = field.code;
  }

  onBlur(field) {
    if (this.isKeywords(field)) {
      this.commitKeywordInput(field);
    }
    if (this.focusedField === field.code) {
      this.focusedField = undefined;
    }
    this.touched[field.code] = true;
    this.validate(field);
  }

  onInput(field, value: string) {
    this.values[field.code] = value;
    if (this.touched[field.code]) {
      this.validate(field);
    }
  }

  // a keyword is added on Enter and on comma (pasting `a, b, c` adds three); the rest stays in the box
  onKeywordInput(field, text: string) {
    if (_.includes(text, ',')) {
      const parts = text.split(',');
      this.keywordInput[field.code] = parts.pop();
      this.addKeywords(field, parts);
      return;
    }
    this.keywordInput[field.code] = text;
  }

  onKeywordKeydown(field, event: KeyboardEvent) {
    const text = this.keywordInput[field.code] || '';
    if (event.key === 'Enter') {
      event.preventDefault();
      this.commitKeywordInput(field);
    } else if (event.key === 'Backspace' && !text && !_.isEmpty(this.values[field.code])) {
      this.removeKeyword(field, this.values[field.code].length - 1);
    }
  }

  removeKeyword(field, index: number) {
    if (this.isDisabled(field)) {
      return;
    }
    this.values[field.code] = _.filter(this.values[field.code], (k, i) => i !== index);
    if (this.touched[field.code]) {
      this.validate(field);
    }
  }

  private commitKeywordInput(field) {
    const text = this.keywordInput[field.code];
    if (text) {
      this.keywordInput[field.code] = '';
      this.addKeywords(field, [text]);
    }
  }

  private addKeywords(field, incoming: string[]) {
    const next = [...(this.values[field.code] || [])];
    _.forEach(incoming, raw => {
      const keyword = _.trim(raw);
      if (keyword && !_.includes(next, keyword)) {
        next.push(keyword);
      }
    });
    this.values[field.code] = next;
    if (this.touched[field.code]) {
      this.validate(field);
    }
  }

  // ---- validation (same rules as shell-manage form/validate.ts) ----

  private validate(field): string {
    const value = this.values[field.code];
    const rules = field.validations || [];
    const requiredRule = _.find(rules, { type: 'required' });
    let error: string;
    if (this.isRequired(field) && this.isEmpty(value)) {
      error = _.get(requiredRule, 'message') || `${this.label(field)} is required`;
    } else {
      const maxRule = _.find(rules, rule => rule.type === 'maxLength' && _.isFinite(Number(rule.value)));
      const length = _.isString(value) || _.isArray(value) ? value.length : 0;
      if (maxRule && length > Number(maxRule.value)) {
        error = maxRule.message || `Maximum ${maxRule.value} characters allowed`;
      }
    }
    this.errors[field.code] = error;
    return error;
  }

  // used to enable "Create" without marking untouched fields as errors
  get isValid(): boolean {
    return !!this.sections && _.every(this.allFields, field => {
      const saved = this.errors[field.code];
      const valid = !this.validate(field);
      this.errors[field.code] = saved;
      return valid;
    });
  }

  private isEmpty(value) {
    return _.isNil(value) || (_.isString(value) && _.trim(value) === '') || (_.isArray(value) && _.isEmpty(value));
  }

  private emptyValue(field) {
    if (field.default !== undefined) {
      return _.cloneDeep(field.default);
    }
    return this.isKeywords(field) || field.dataType === 'list' ? [] : '';
  }

  // ---- actions ----

  create() {
    if (this.isSubmitting || !this.sections) {
      return;
    }
    _.forEach(this.allFields, field => {
      if (this.isKeywords(field)) {
        this.commitKeywordInput(field);
      }
      this.touched[field.code] = true;
    });
    const hasErrors = _.some(this.allFields, field => !!this.validate(field));
    if (hasErrors) {
      return;
    }
    this.isSubmitting = true;
    this.submitError = undefined;
    const values = _.cloneDeep(this.values);
    this.shellService.create(values).pipe(takeUntil(this.onComponentDestroy$)).subscribe(result => {
      this.isSubmitting = false;
      this.created.emit({
        ...values,
        identifier: result.identifier,
        versionKey: result.versionKey,
        status: 'Live',
        lastUpdatedOn: new Date().toISOString()
      });
    }, err => {
      this.isSubmitting = false;
      this.submitError = this.errorMessage(err, 'Failed to create the shell');
    });
  }

  close() {
    if (!this.isSubmitting) {
      this.closed.emit();
    }
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.close();
  }

  trackByCode(index: number, field: any) {
    return field.code;
  }

  private errorMessage(err: any, fallback: string): string {
    return _.get(err, 'params.errmsg') || _.get(err, 'error.params.errmsg') || fallback;
  }

  ngOnDestroy() {
    // the host element lives in <body>, so it has to be removed explicitly
    const element = this.elementRef.nativeElement;
    if (element.parentNode) {
      element.parentNode.removeChild(element);
    }
    document.body.style.overflow = this.previousBodyOverflow || '';
    this.onComponentDestroy$.next();
    this.onComponentDestroy$.complete();
  }
}
