import React from 'react';
import { UserListScreen } from './clients';

export default function AdminCustomers() {
  return <UserListScreen role="customer" headerTitle="Customers" headerSub="Registered app users" createLabel="Add customer" />;
}
