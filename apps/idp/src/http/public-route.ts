// SPDX-License-Identifier: Apache-2.0
// Marks a route that deliberately has no authentication guard (.claude/rules/backend.md).
// Every use needs a comment saying why the route is safe without one.

import { SetMetadata } from '@nestjs/common';

const PUBLIC_ROUTE = 'vrata:public-route';

export const PublicRoute = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLIC_ROUTE, true);
