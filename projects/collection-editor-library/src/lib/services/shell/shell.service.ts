import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, of, throwError } from 'rxjs';
import { map } from 'rxjs/operators';
import * as _ from 'lodash-es';
import { v4 as uuidv4 } from 'uuid';
import { EditorService } from '../editor/editor.service';
import { PublicDataService } from '../public-data/public-data.service';
import { ConfigService } from '../config/config.service';

export interface ShellSearchResult {
  count: number;
  content: any[];
}

export interface ShellCreateResult {
  identifier: string;
  versionKey: string;
}

@Injectable({
  providedIn: 'root'
})
export class ShellService {
  constructor(private httpClient: HttpClient, private editorService: EditorService,
              private publicDataService: PublicDataService, private configService: ConfigService) { }

  // search and create must use the same channel / framework, otherwise a created shell never shows up in the search
  private get channel(): string {
    return localStorage.getItem('channelId') || _.get(this.editorService, 'editorConfig.context.channel');
  }

  private get framework(): string {
    return localStorage.getItem('frameworkId') || _.get(this.editorService, 'editorConfig.context.framework');
  }

  private get tenantHeader(): { tenantid?: string } {
    const tenantId = localStorage.getItem('tenantId');
    return tenantId ? { tenantid: tenantId } : {};
  }

  /**
   * Search Live shells of the current channel.
   * identifier -> exact lookup, query -> name search, neither -> plain paginated list
   */
  search(options: { query?: string, identifier?: string, limit?: number, offset?: number }): Observable<ShellSearchResult> {
    const url = localStorage.getItem('shellFindURL');
    if (!url) {
      console.error('shellFindURL is not set in localStorage');
      return of({ count: 0, content: [] });
    }
    const filters: any = {
      status: ['Live'],
      primaryCategory: ['Shell'],
      IL_FUNC_OBJECT_TYPE: ['Collection'],
      channel: this.channel,
      framework: this.framework
    };
    if (options.identifier) {
      filters.identifier = [options.identifier];
    }
    const request: any = {
      filters,
      sort_by: { lastUpdatedOn: 'desc' },
      limit: options.limit || 5,
      offset: options.offset || 0
    };
    if (!_.isEmpty(_.trim(options.query))) {
      request.query = _.trim(options.query);
    }
    const headers = new HttpHeaders({ 'Content-Type': 'application/json', ...this.tenantHeader });
    return this.httpClient.post(url, { request }, { headers }).pipe(
      map((res: any) => ({
        count: _.get(res, 'result.count', 0),
        content: _.get(res, 'result.content', [])
      }))
    );
  }

  /** Create form of the Shell category (forms.create.properties), in sb-dynamic-form section format. */
  getCreateForm(): Observable<any[]> {
    return this.editorService.getCategoryDefinition('Shell', this.channel, 'Collection').pipe(
      map((res: any) => _.get(res, 'result.objectCategoryDefinition.forms.create.properties', []))
    );
  }

  /** Creates a Live shell — same payload as the content-editor shell-manage `createShell`. */
  create(values: any): Observable<ShellCreateResult> {
    const context = _.get(this.editorService, 'editorConfig.context', {});
    const createdBy = _.get(context, 'user.id');
    if (!createdBy || !this.channel || !this.framework) {
      return throwError({ params: { errmsg: 'Missing user, channel or framework to create a shell' } });
    }
    // drop blank optional fields so they are not sent as empty values
    const content = _.omitBy(values, value => _.isNil(value) || value === '' || (_.isArray(value) && _.isEmpty(value)));
    const req = {
      url: _.get(this.configService.urlConFig, 'URLS.CONTENT.CREATE'),
      header: this.tenantHeader,
      data: {
        request: {
          content: {
            ...content,
            code: uuidv4(),
            createdBy,
            // a shell belongs to the shell channel / framework (same as content-editor shell-manage config),
            // not to the course's org / target frameworks from the editor context
            createdFor: [this.channel],
            mimeType: 'application/vnd.ekstep.content-collection',
            primaryCategory: 'Shell',
            channel: this.channel,
            framework: this.framework,
            targetFWIds: [this.framework],
            contentType: 'Collection',
            resourceType: 'Collection',
            status: 'Live'
          }
        }
      }
    };
    return this.publicDataService.post(req).pipe(
      map((res: any) => ({
        identifier: _.get(res, 'result.identifier') || _.get(res, 'result.node_id'),
        versionKey: _.get(res, 'result.versionKey')
      }))
    );
  }
}
