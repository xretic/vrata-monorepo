// SPDX-License-Identifier: Apache-2.0
'use client';

import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { pageOf, userResponse } from '@vrata/contracts/admin';
import { Button, Field, Input, SearchIcon } from '@vrata/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { UserRow, type UserSummary } from '../../entities/user';
import { bffPath, callBff } from '../../shared/api/call-bff';
import { useDebounced } from '../../shared/lib/use-debounced';
import { Failure } from '../../shared/ui/failure';

const page = pageOf(userResponse);

export interface UserSearchProps {
  readonly realm: string;
  /** The first page of everyone, from the server. */
  readonly initial: { readonly items: readonly UserSummary[]; readonly next: string | null };
}

export function UserSearch({ realm, initial }: UserSearchProps) {
  const t = useTranslations();
  const [text, setText] = useState('');
  const email = useDebounced(text.trim());
  const users = useInfiniteQuery({
    queryKey: ['users', realm, email],
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({
        ...(email === '' ? {} : { email }),
        ...(pageParam === null ? {} : { after: pageParam }),
      });
      return callBff(`${bffPath(realm, 'users')}?${query.toString()}`, page);
    },
    initialPageParam: null as string | null,
    getNextPageParam: ({ next }) => next,
    placeholderData: keepPreviousData,
    ...(email === ''
      ? { initialData: { pages: [{ ...initial, items: [...initial.items] }], pageParams: [null] } }
      : {}),
  });
  const found = users.data?.pages.flatMap(({ items }) => items) ?? [];
  return (
    <>
      <div className="mb-4">
        <Field label={t('users.search')}>
          {(control) => (
            <Input
              {...control}
              icon={SearchIcon}
              type="search"
              autoComplete="off"
              maxLength={254}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <ul className="flex flex-col gap-0.5">
        {found.map((user) => (
          <UserRow key={user.id} realm={realm} user={user} />
        ))}
      </ul>
      <p role="status" className="px-3 text-muted-foreground">
        {users.isPending && t('common.loading')}
        {users.isSuccess && found.length === 0 && t('users.none')}
      </p>
      <Failure error={users.error} />
      {users.hasNextPage && (
        <Button
          variant="outline"
          className="mt-3 w-full"
          disabled={users.isFetchingNextPage}
          onClick={() => void users.fetchNextPage()}
        >
          {t('common.more')}
        </Button>
      )}
    </>
  );
}
