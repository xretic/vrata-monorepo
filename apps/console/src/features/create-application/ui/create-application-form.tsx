// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { clientCreatedResponse } from '@vrata/contracts/admin';
import { AddIcon, Button, Choice, Field, Input, LinkIcon } from '@vrata/ui';
import { useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import type { z } from 'zod';
import { CLIENT_PICTURES, type RedirectUriProblem } from '../../../entities/client';
import { bffErrorCode, bffPath, callBff } from '../../../shared/api/call-bff';
import { Failure } from '../../../shared/ui/failure';
import { newApplicationSchema, toCreateRequest, type NewApplication } from '../model/form';

export type CreatedApplication = z.infer<typeof clientCreatedResponse>;

export interface CreateApplicationFormProps {
  readonly realm: string;
  /** Gets the new secret once. Keep it in component state only (ADR-0020). */
  readonly onCreated: (created: CreatedApplication) => void;
  /** Shown beside the form: what the current answers lead to. */
  readonly children: (draft: Pick<NewApplication, 'kind' | 'name' | 'ownApp'>) => ReactNode;
}

const KINDS = [
  ['server', 'serverText'],
  ['public', 'publicText'],
  ['service', 'serviceText'],
] as const;

const URI_PROBLEMS: readonly string[] = [
  'wildcard',
  'notUrl',
  'scheme',
  'fragment',
  'credentials',
  'tooLong',
] satisfies RedirectUriProblem[];
function isUriProblem(code: string | undefined): code is RedirectUriProblem {
  return code !== undefined && URI_PROBLEMS.includes(code);
}

export function CreateApplicationForm({ realm, onCreated, children }: CreateApplicationFormProps) {
  const t = useTranslations('newApplication');
  const app = useTranslations('application');
  const uriProblem = useTranslations('uriProblem');
  const [error, setError] = useState<unknown>();
  const form = useForm<NewApplication>({
    resolver: zodResolver(newApplicationSchema),
    mode: 'onTouched',
    defaultValues: { kind: 'server', name: '', clientId: '', uri: '', ownApp: false },
  });
  const [kind, name, ownApp] = useWatch({
    control: form.control,
    name: ['kind', 'name', 'ownApp'],
  });
  const { errors, isSubmitting } = form.formState;
  const clientIdError = () => {
    if (errors.clientId === undefined) return undefined;
    return errors.clientId.type === 'taken' ? t('clientIdTaken') : t('clientIdInvalid');
  };
  const uriCode = errors.uri?.message;

  const create = async (input: NewApplication) => {
    setError(undefined);
    try {
      const body = toCreateRequest(input);
      onCreated(
        await callBff(bffPath(realm, 'clients'), clientCreatedResponse, { method: 'POST', body }),
      );
    } catch (failure) {
      if (bffErrorCode(failure) === 'conflict') {
        form.setError('clientId', { type: 'taken' }, { shouldFocus: true });
      } else {
        setError(failure);
      }
    }
  };

  return (
    <div className="mt-8 grid items-start gap-12 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <form
        noValidate
        method="post"
        className="flex min-w-0 flex-col gap-7"
        onSubmit={(event) => {
          void form.handleSubmit(create)(event);
        }}
      >
        <fieldset className="min-w-0">
          <legend className="mb-2.5 text-sm font-medium">{t('where')}</legend>
          <div className="flex flex-col gap-2.5">
            {KINDS.map(([value, text]) => (
              <Choice
                key={value}
                type="radio"
                value={value}
                label={t(value)}
                description={t(text)}
                {...CLIENT_PICTURES[value]}
                {...form.register('kind')}
              />
            ))}
          </div>
        </fieldset>
        <Field label={app('name')} error={errors.name ? app('nameMissing') : undefined}>
          {(control) => (
            <Input {...control} {...form.register('name')} maxLength={100} autoComplete="off" />
          )}
        </Field>
        <Field label={t('clientId')} hint={t('clientIdHint')} error={clientIdError()}>
          {(control) => (
            <Input {...control} {...form.register('clientId')} mono autoComplete="off" />
          )}
        </Field>
        {kind !== 'service' && (
          <>
            <Field
              label={t('uri')}
              hint={t('uriHint')}
              error={isUriProblem(uriCode) ? uriProblem(uriCode) : undefined}
            >
              {(control) => (
                <Input
                  {...control}
                  {...form.register('uri')}
                  mono
                  icon={LinkIcon}
                  type="url"
                  autoComplete="off"
                  placeholder="https://"
                />
              )}
            </Field>
            <Choice
              type="checkbox"
              label={t('own')}
              description={t('ownText')}
              {...form.register('ownApp')}
            />
          </>
        )}
        <Failure error={error} />
        <div>
          <Button type="submit" disabled={isSubmitting}>
            <AddIcon className="size-5" />
            {t('submit')}
          </Button>
        </div>
      </form>
      {children({ kind, name, ownApp })}
    </div>
  );
}
